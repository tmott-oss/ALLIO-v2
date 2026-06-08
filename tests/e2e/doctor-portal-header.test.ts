import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

const APP_URL = process.env.E2E_APP_URL || "http://localhost:5173";
const API_URL = process.env.E2E_API_URL || "http://localhost:5000";
const DOCTOR_EMAIL = process.env.E2E_DOCTOR_EMAIL || "amy@quantumjourney.energy";

const CHROMIUM_PATH =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  process.env.REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE;

const ROUTES = ["/doctors", "/doctor/signup", "/doctor-network"] as const;
const VIEWPORTS = [
  { label: "desktop", width: 1280, height: 800 },
  { label: "mobile", width: 400, height: 800 },
] as const;

interface SessionCookie {
  name: string;
  value: string;
}

async function loginAsDoctor(): Promise<SessionCookie> {
  // dev-login is rate-limited (30/15min). Retry with backoff on 429 so
  // repeated test runs in quick succession don't fail flakily.
  const delays = [0, 5_000, 15_000, 30_000, 45_000];
  let lastErr: string = "";
  for (const wait of delays) {
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const res = await fetch(`${API_URL}/api/auth/dev-login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: DOCTOR_EMAIL }),
    });
    if (res.ok) {
      const setCookie = res.headers.get("set-cookie");
      if (!setCookie) throw new Error("dev-login did not return Set-Cookie");
      const match = /connect\.sid=([^;]+)/.exec(setCookie);
      if (!match) {
        throw new Error(`Could not parse session cookie from: ${setCookie}`);
      }
      return { name: "connect.sid", value: match[1] };
    }
    lastErr = `${res.status} ${res.statusText} ${await res.text()}`;
    if (res.status !== 429) break;
  }
  throw new Error(`dev-login failed after retries: ${lastErr}`);
}

async function isApiReachable(): Promise<boolean> {
  try {
    const r = await fetch(`${API_URL}/api/auth/user`);
    return r.status < 500;
  } catch {
    return false;
  }
}

async function isAppReachable(): Promise<boolean> {
  try {
    const r = await fetch(APP_URL);
    return r.ok;
  } catch {
    return false;
  }
}

let browser: Browser | undefined;

beforeAll(async () => {
  // Hard precondition: this test guards a regression doctors would see in
  // production, so we MUST actually drive the app. Refuse to run silently.
  const apiOk = await isApiReachable();
  const appOk = await isAppReachable();
  if (!apiOk || !appOk) {
    throw new Error(
      `Doctor portal header e2e test requires the api-server (${API_URL}) and ` +
        `ffpma app (${APP_URL}) to be running. ` +
        `Reachability: api=${apiOk} app=${appOk}. ` +
        `Start them with the "Start application" workflow (or set ` +
        `E2E_API_URL / E2E_APP_URL) before running this test.`,
    );
  }
  if (!CHROMIUM_PATH) {
    throw new Error(
      "REPLIT_PLAYWRIGHT_CHROMIUM_EXECUTABLE (or PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) " +
        "must point to a Chromium binary for this e2e test.",
    );
  }
  browser = await chromium.launch({
    executablePath: CHROMIUM_PATH,
    headless: true,
  });
}, 60_000);

afterAll(async () => {
  await browser?.close();
});

async function newDoctorContext(
  width: number,
  height: number,
  cookie: SessionCookie,
): Promise<BrowserContext> {
  if (!browser) throw new Error("browser not initialized");
  const appOrigin = new URL(APP_URL);
  const apiOrigin = new URL(API_URL);
  const ctx = await browser.newContext({
    viewport: { width, height },
    ignoreHTTPSErrors: true,
  });
  await ctx.addCookies([
    {
      name: cookie.name,
      value: cookie.value,
      domain: apiOrigin.hostname,
      path: "/",
      httpOnly: true,
      secure: false,
      sameSite: "Lax",
    },
    {
      name: cookie.name,
      value: cookie.value,
      domain: appOrigin.hostname,
      path: "/",
      httpOnly: true,
      secure: false,
      sameSite: "Lax",
    },
  ]);
  // Forward any /api/* request originating from the app to the api-server,
  // attaching the session cookie. This mirrors what a Vite dev proxy would do.
  await ctx.route("**/api/**", async (route) => {
    const req = route.request();
    const reqUrl = new URL(req.url());
    if (reqUrl.host === apiOrigin.host) {
      return route.continue();
    }
    const targetUrl = `${API_URL}${reqUrl.pathname}${reqUrl.search}`;
    const headers = { ...req.headers(), cookie: `${cookie.name}=${cookie.value}` };
    delete (headers as Record<string, string>).host;
    try {
      const resp = await ctx.request.fetch(targetUrl, {
        method: req.method(),
        headers,
        data: req.postDataBuffer() ?? undefined,
      });
      const body = await resp.body();
      await route.fulfill({
        status: resp.status(),
        headers: resp.headers(),
        body,
      });
    } catch (err) {
      await route.fulfill({
        status: 502,
        contentType: "application/json",
        body: JSON.stringify({ error: String(err) }),
      });
    }
  });
  return ctx;
}

async function gotoAndWait(page: Page, route: string) {
  await page.goto(`${APP_URL}${route}`, { waitUntil: "domcontentloaded" });
  // The AppLayout shell mounts before any inner page query resolves, so wait
  // for the header to be present in the DOM (not just visible — slow API calls
  // on inner pages must not hide the shell).
  await page.waitForSelector('[data-testid="app-header"]', {
    state: "attached",
    timeout: 45_000,
  });
}

interface OverlapResult {
  count: number;
  samples: string[];
}

async function findOverlappingStickyBars(page: Page): Promise<OverlapResult> {
  return page.evaluate(() => {
    const header = document.querySelector('[data-testid="app-header"]');
    if (!header) return { count: -1, samples: ["app-header missing"] };

    // Notification/toast portals (Sonner/Radix) are intentionally fixed and
    // sometimes anchor at top-0 on mobile, but they hold transient toasts —
    // they are NOT a competing app header. Skip any element inside such a
    // portal, or that itself looks like one.
    const isToastPortalRoot = (el: Element) => {
      const role = el.getAttribute("role");
      if (role === "region" || role === "status" || role === "alert") return true;
      const aria = (el.getAttribute("aria-label") || "").toLowerCase();
      if (/notification|toast/.test(aria)) return true;
      const lbl = (el.getAttribute("aria-labelledby") || "").toLowerCase();
      if (/toast|sonner/.test(lbl)) return true;
      // Sonner renders its container as <section> or <ol> with id "toaster" or
      // attributes like data-sonner-toaster.
      if (el.hasAttribute("data-sonner-toaster")) return true;
      if (el.hasAttribute("data-radix-toast-viewport")) return true;
      return false;
    };
    const portalRoots = Array.from(document.querySelectorAll("*")).filter(
      isToastPortalRoot,
    );
    const inPortal = (el: Element) =>
      portalRoots.some((p) => p === el || p.contains(el));

    const all = Array.from(document.querySelectorAll("*"));
    const offenders = all.filter((el) => {
      if (el === header || header.contains(el)) return false;
      if (header.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_CONTAINS) {
        return false;
      }
      if (inPortal(el)) return false;
      const cs = getComputedStyle(el as Element);
      if (cs.position !== "sticky" && cs.position !== "fixed") return false;
      if (cs.visibility === "hidden" || cs.display === "none") return false;
      const opacity = parseFloat(cs.opacity || "1");
      if (opacity < 0.1) return false;
      const r = (el as Element).getBoundingClientRect();
      if (!(r.top <= 16 && r.height > 8 && r.width > 100)) return false;
      // Empty containers (e.g., a portal slot with no toasts) are not visible
      // overlapping bars even if they are technically positioned at top-0.
      if (!(el as HTMLElement).innerText?.trim()) {
        // Treat as offender only if it has visible borders/background that
        // would actually show up as a bar.
        const hasBg = cs.backgroundColor !== "rgba(0, 0, 0, 0)" && cs.backgroundColor !== "transparent";
        const hasBorder = parseFloat(cs.borderTopWidth || "0") > 0;
        if (!hasBg && !hasBorder) return false;
      }
      return true;
    });
    return {
      count: offenders.length,
      samples: offenders.slice(0, 5).map((el) => {
        const tag = el.tagName.toLowerCase();
        const cls = String((el as HTMLElement).className || "").slice(0, 100);
        const tid = (el as HTMLElement).getAttribute("data-testid") || "";
        return `${tag}${tid ? `[data-testid="${tid}"]` : ""}.${cls}`;
      }),
    };
  });
}

describe("doctor portal: app header is single and not duplicated", () => {
  let cookie: SessionCookie;

  beforeAll(async () => {
    cookie = await loginAsDoctor();
  }, 120_000);

  for (const vp of VIEWPORTS) {
    for (const route of ROUTES) {
      it(
        `${route} @ ${vp.label} (${vp.width}x${vp.height}) renders exactly one app header with no overlapping sticky bar`,
        async () => {
          const ctx = await newDoctorContext(vp.width, vp.height, cookie);
            const page = await ctx.newPage();
            try {
              await gotoAndWait(page, route);

              // Single visible <header>
              const visibleHeaders = await page.locator("header").evaluateAll(
                (els) =>
                  els.filter((el) => {
                    const cs = getComputedStyle(el as Element);
                    return cs.visibility !== "hidden" && cs.display !== "none";
                  }).length,
              );
              expect(
                visibleHeaders,
                `expected exactly one visible <header> on ${route} @ ${vp.label}`,
              ).toBe(1);

              // Single AppLayout header
              const appHeaders = page.locator('[data-testid="app-header"]');
              expect(
                await appHeaders.count(),
                `expected exactly one [data-testid="app-header"] on ${route} @ ${vp.label}`,
              ).toBe(1);

              // Sidebar toggle, notification bell, and a user-menu trigger live
              // inside the AppLayout header.
              const appHeader = appHeaders.first();
              expect(
                await appHeader
                  .locator('[data-testid="button-sidebar-toggle"]')
                  .count(),
              ).toBe(1);
              const bell = appHeader.locator(
                'button[aria-label*="notification" i], svg.lucide-bell',
              );
              expect(
                await bell.count(),
                `expected a notification bell inside the app header on ${route} @ ${vp.label}`,
              ).toBeGreaterThan(0);
              // HeaderUserMenu renders an explicitly tagged trigger button.
              expect(
                await appHeader
                  .locator('[data-testid="button-user-menu"]')
                  .count(),
                `expected exactly one user-menu trigger inside the app header on ${route} @ ${vp.label}`,
              ).toBe(1);

              // No second sticky/fixed bar overlapping the top of the viewport.
              const overlap = await findOverlappingStickyBars(page);
              expect(
                overlap.count,
                `Found ${overlap.count} overlapping sticky/fixed bar(s) on ${route} @ ${vp.label}: ${overlap.samples.join(" | ")}`,
              ).toBe(0);
            } finally {
              await page.close();
              await ctx.close();
            }
          },
          120_000,
        );
    }
  }
});
