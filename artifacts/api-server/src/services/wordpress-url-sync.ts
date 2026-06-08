import { db } from "../db";
import { clinics, doctorOnboarding, syncJobs, syncEvents } from "@shared/schema";
import { eq } from "drizzle-orm";
import {
  CANONICAL_WP_HOST,
  HIGH_TRAFFIC_LINKS,
  canonicalClinicSignupUrl,
  canonicalDoctorReferralUrl,
  checkUrlDrift,
  type HighTrafficLink,
} from "@shared/canonical-urls";

const rawWpUrl = process.env.WP_SITE_URL || CANONICAL_WP_HOST;
const WP_SITE_URL = rawWpUrl.startsWith("http") ? rawWpUrl : `https://${rawWpUrl}`;
const APP_URL = process.env.APP_URL || "https://app.forgottenformula.com";

export interface UrlDriftItem {
  entityType: "clinic" | "doctor" | "wp_page";
  entityId: string;
  wpEntityId?: number | string | null;
  field: string;
  reason: string;
  current: string | null;
  canonical: string;
}

export interface HighTrafficCheck {
  key: string;
  label: string;
  canonicalUrl: string;
  status: number | null;
  ok: boolean;
  finalUrl?: string;
  error?: string;
}

export interface UrlSyncReport {
  jobId?: string;
  startedAt: string;
  completedAt: string;
  mode: "inventory" | "apply";
  totalScanned: number;
  totalDrifted: number;
  totalFixed: number;
  totalFailed: number;
  pushedToWordPress: number;
  drift: UrlDriftItem[];
  fixed: UrlDriftItem[];
  failed: Array<UrlDriftItem & { error: string }>;
  highTraffic: HighTrafficCheck[];
}

interface SyncOptions {
  apply?: boolean;
  pushToWordPress?: boolean;
  triggeredBy?: string;
}

function getWpAuthHeader(): string | null {
  const WP_USERNAME = process.env.WP_USERNAME;
  const WP_PASSWORD = process.env.WP_PASSWORD || process.env.WP_APPLICATION_PASSWORD;
  if (!WP_USERNAME || !WP_PASSWORD) return null;
  return `Basic ${Buffer.from(`${WP_USERNAME}:${WP_PASSWORD}`).toString("base64")}`;
}

async function pushDoctorSignupUrlToWp(wpUserId: number, signupUrl: string): Promise<void> {
  const auth = getWpAuthHeader();
  if (!auth) throw new Error("WP credentials not configured for URL push");
  const response = await fetch(`${WP_SITE_URL}/wp-json/wp/v2/users/${wpUserId}`, {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ meta: { ffpma_member_signup_url: signupUrl } }),
  });
  if (!response.ok) {
    throw new Error(`WP user_meta update failed: ${response.status} ${response.statusText}`);
  }
}

interface WpPage {
  id: number;
  slug: string;
  link: string;
  content: { rendered: string; raw?: string };
}

async function fetchWpPageBySlug(slug: string): Promise<WpPage | null> {
  const auth = getWpAuthHeader();
  const headers: Record<string, string> = {};
  if (auth) headers.Authorization = auth;
  const url = `${WP_SITE_URL}/wp-json/wp/v2/pages?slug=${encodeURIComponent(slug)}&context=${auth ? "edit" : "view"}`;
  try {
    const res = await fetch(url, { headers });
    if (!res.ok) return null;
    const pages = (await res.json()) as WpPage[];
    return pages[0] || null;
  } catch {
    return null;
  }
}

async function rewriteWpPageContent(pageId: number, newContent: string): Promise<void> {
  const auth = getWpAuthHeader();
  if (!auth) throw new Error("WP credentials not configured for page rewrite");
  const res = await fetch(`${WP_SITE_URL}/wp-json/wp/v2/pages/${pageId}`, {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json" },
    body: JSON.stringify({ content: newContent }),
  });
  if (!res.ok) {
    throw new Error(`WP page update failed: ${res.status} ${res.statusText}`);
  }
}

/**
 * Scan a WP page's HTML for stale references (wrong host, legacy paths,
 * known stale needles) and rewrite them to point at the canonical URL.
 */
async function reconcileWpPageLinks(
  link: HighTrafficLink,
  jobId: string | null,
  apply: boolean,
): Promise<UrlDriftItem | null> {
  if (!link.wpPageSlug) return null;
  const page = await fetchWpPageBySlug(link.wpPageSlug);
  if (!page) return null;

  const canonical = link.canonicalUrl(APP_URL, WP_SITE_URL);
  const html = page.content.raw || page.content.rendered || "";
  const needles = new Set<string>(link.staleNeedles || []);

  // Always treat any non-canonical absolute reference to the canonical path
  // segment as drift (e.g. www.forgottenformula.com/member when canonical is app.*).
  const canonicalUrlObj = new URL(canonical);
  const pathSegment = canonicalUrlObj.pathname;

  const driftedNeedles: string[] = [];
  for (const needle of needles) {
    if (html.includes(needle)) driftedNeedles.push(needle);
  }
  // Detect references to the canonical path on the wrong host
  const wrongHostPattern = new RegExp(
    `https?://(?!${canonicalUrlObj.host.replace(/\./g, "\\.")})[^\\s"'<>]+${pathSegment.replace(/\//g, "\\/")}\\b`,
    "g",
  );
  const wrongHostMatches = html.match(wrongHostPattern) || [];

  if (driftedNeedles.length === 0 && wrongHostMatches.length === 0) return null;

  const item: UrlDriftItem = {
    entityType: "wp_page",
    entityId: page.slug,
    wpEntityId: page.id,
    field: "content",
    reason: wrongHostMatches.length > 0 ? "wrong_host" : "stale_needle",
    current: [...new Set([...driftedNeedles, ...wrongHostMatches])].join(", ").slice(0, 240),
    canonical,
  };

  if (!apply) return item;

  let updated = html;
  for (const match of new Set(wrongHostMatches)) {
    updated = updated.split(match).join(canonical);
  }
  for (const needle of driftedNeedles) {
    updated = updated.split(needle).join(canonical);
  }
  if (updated === html) return item;

  await rewriteWpPageContent(page.id, updated);
  if (jobId) {
    await db.insert(syncEvents).values({
      jobId,
      eventType: "url_corrected",
      entityType: "wp_page",
      entityId: page.slug,
      wpEntityId: String(page.id),
      status: "success",
      details: JSON.stringify({ canonical, replaced: [...new Set([...driftedNeedles, ...wrongHostMatches])] }),
    });
  }
  return item;
}

/**
 * Live HTTP spot-check of every high-traffic URL. Records the final status
 * code (and final redirected URL) so admins can see at a glance whether
 * member, clinic, doctor, and product entry points are reachable.
 */
async function spotCheckHighTrafficUrls(): Promise<HighTrafficCheck[]> {
  const results: HighTrafficCheck[] = [];
  for (const link of HIGH_TRAFFIC_LINKS) {
    const url = link.canonicalUrl(APP_URL, WP_SITE_URL);
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 7000);
      const res = await fetch(url, { method: "GET", redirect: "follow", signal: controller.signal });
      clearTimeout(t);
      results.push({
        key: link.key,
        label: link.label,
        canonicalUrl: url,
        status: res.status,
        ok: res.status < 400,
        finalUrl: res.url,
      });
    } catch (err: any) {
      results.push({
        key: link.key,
        label: link.label,
        canonicalUrl: url,
        status: null,
        ok: false,
        error: err?.message || String(err),
      });
    }
  }
  return results;
}

/**
 * Inspects DB-backed WordPress link fields (clinics, doctor onboarding),
 * scans high-traffic WP pages for stale embedded references, optionally
 * repairs everything, then spot-checks live URLs. Returns a full report.
 */
export async function syncWordPressUrls(options: SyncOptions = {}): Promise<UrlSyncReport> {
  const { apply = true, pushToWordPress = false, triggeredBy = "manual" } = options;
  const startedAt = new Date();

  let jobId: string | null = null;
  if (apply) {
    const [job] = await db
      .insert(syncJobs)
      .values({ syncType: "full", status: "running", startedAt, triggeredBy })
      .returning();
    jobId = job.id;
  }

  const drift: UrlDriftItem[] = [];
  const fixed: UrlDriftItem[] = [];
  const failed: Array<UrlDriftItem & { error: string }> = [];
  let totalScanned = 0;
  let pushedToWordPress = 0;

  try {
    const allClinics = await db.select().from(clinics);
    for (const clinic of allClinics) {
      if (!clinic.wpClinicId) continue;
      totalScanned++;
      const canonical = canonicalClinicSignupUrl(clinic.wpClinicId, WP_SITE_URL);
      const check = checkUrlDrift(clinic.signupUrl, canonical);
      if (!check.isDrifted) continue;

      const item: UrlDriftItem = {
        entityType: "clinic",
        entityId: clinic.id,
        wpEntityId: clinic.wpClinicId,
        field: "signupUrl",
        reason: check.reason || "drift",
        current: check.current,
        canonical: check.canonical,
      };
      drift.push(item);
      if (!apply) continue;

      try {
        await db.update(clinics).set({ signupUrl: canonical }).where(eq(clinics.id, clinic.id));
        if (jobId) {
          await db.insert(syncEvents).values({
            jobId,
            eventType: "url_corrected",
            entityType: "clinic",
            entityId: clinic.id,
            wpEntityId: String(clinic.wpClinicId),
            status: "success",
            details: JSON.stringify({ field: "signupUrl", from: check.current, to: canonical, reason: check.reason }),
          });
        }
        fixed.push(item);
      } catch (err: any) {
        failed.push({ ...item, error: err.message });
      }
    }

    const allDoctors = await db.select().from(doctorOnboarding);
    for (const doctor of allDoctors) {
      if (!doctor.doctorCode) continue;
      totalScanned++;
      const canonical = canonicalDoctorReferralUrl(doctor.doctorCode, APP_URL);
      const check = checkUrlDrift(doctor.memberSignupUrl, canonical);
      if (!check.isDrifted) continue;

      const item: UrlDriftItem = {
        entityType: "doctor",
        entityId: doctor.id,
        wpEntityId: doctor.wpUserId ?? null,
        field: "memberSignupUrl",
        reason: check.reason || "drift",
        current: check.current,
        canonical: check.canonical,
      };
      drift.push(item);
      if (!apply) continue;

      try {
        await db
          .update(doctorOnboarding)
          .set({ memberSignupUrl: canonical })
          .where(eq(doctorOnboarding.id, doctor.id));
        if (jobId) {
          await db.insert(syncEvents).values({
            jobId,
            eventType: "url_corrected",
            entityType: "doctor",
            entityId: doctor.id,
            wpEntityId: doctor.wpUserId ? String(doctor.wpUserId) : null,
            status: "success",
            details: JSON.stringify({ field: "memberSignupUrl", from: check.current, to: canonical, reason: check.reason }),
          });
        }
        fixed.push(item);

        if (pushToWordPress && doctor.wpUserId) {
          try {
            await pushDoctorSignupUrlToWp(doctor.wpUserId, canonical);
            pushedToWordPress++;
          } catch (pushErr: any) {
            if (jobId) {
              await db.insert(syncEvents).values({
                jobId,
                eventType: "url_pushed",
                entityType: "doctor",
                entityId: doctor.id,
                wpEntityId: String(doctor.wpUserId),
                status: "error",
                details: JSON.stringify({ error: pushErr.message }),
              });
            }
          }
        }
      } catch (err: any) {
        failed.push({ ...item, error: err.message });
      }
    }

    // Reconcile WordPress page content for high-traffic links
    for (const link of HIGH_TRAFFIC_LINKS) {
      if (!link.wpPageSlug) continue;
      totalScanned++;
      try {
        const pageItem = await reconcileWpPageLinks(link, jobId, apply);
        if (pageItem) {
          drift.push(pageItem);
          if (apply) fixed.push(pageItem);
        }
      } catch (err: any) {
        failed.push({
          entityType: "wp_page",
          entityId: link.wpPageSlug,
          wpEntityId: null,
          field: "content",
          reason: "rewrite_failed",
          current: null,
          canonical: link.canonicalUrl(APP_URL, WP_SITE_URL),
          error: err.message,
        });
      }
    }

    const highTraffic = await spotCheckHighTrafficUrls();
    const completedAt = new Date();

    if (jobId) {
      await db
        .update(syncJobs)
        .set({
          status: failed.length > 0 ? "failed" : "completed",
          completedAt,
          totalItems: totalScanned,
          processedItems: drift.length,
          successItems: fixed.length,
          failedItems: failed.length,
          errorLog:
            failed.length > 0 || highTraffic.some((h) => !h.ok)
              ? JSON.stringify({ failed: failed.slice(0, 20), brokenLinks: highTraffic.filter((h) => !h.ok) })
              : null,
        })
        .where(eq(syncJobs.id, jobId));
    }

    return {
      jobId: jobId ?? undefined,
      startedAt: startedAt.toISOString(),
      completedAt: completedAt.toISOString(),
      mode: apply ? "apply" : "inventory",
      totalScanned,
      totalDrifted: drift.length,
      totalFixed: fixed.length,
      totalFailed: failed.length,
      pushedToWordPress,
      drift,
      fixed,
      failed,
      highTraffic,
    };
  } catch (err: any) {
    if (jobId) {
      await db
        .update(syncJobs)
        .set({ status: "failed", completedAt: new Date(), errorLog: err.message })
        .where(eq(syncJobs.id, jobId));
    }
    throw err;
  }
}

/**
 * Read-only inventory: detect drift and run the high-traffic spot-check
 * without writing anything (no syncJobs row, no syncEvents, no WP writes).
 */
export async function inventoryWordPressUrlDrift(): Promise<UrlSyncReport> {
  return syncWordPressUrls({ apply: false, triggeredBy: "inventory" });
}
