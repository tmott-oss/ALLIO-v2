import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// Verifies the WP push path doesn't drop compound roles on
// new-user creation.
//
// 1) Runtime check on createWordPressUser: passing roles=
//    ["ff_healer","wholesale_customer"] must POST those exact
//    slugs to wp-json/wp/v2/users (not just the primary role).
// 2) Source-level guard on pushUserToWordPress: the create
//    branch must forward the full wpRoles array AND persist
//    users.wpRoles as the joined slug list (so the local
//    mirror matches WP and downstream resolveAppRole sees the
//    compound role).

const fetchSpy = vi.fn();

beforeEach(() => {
  fetchSpy.mockReset();
  vi.stubGlobal("fetch", fetchSpy);
  process.env.WP_USERNAME = "x";
  process.env.WP_APPLICATION_PASSWORD = "y";
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("createWordPressUser respects roles[]", () => {
  it("posts the full compound role array verbatim", async () => {
    fetchSpy.mockResolvedValueOnce({ ok: true, json: async () => ({ id: 42, username: "h" }) });
    const { createWordPressUser } = await import(
      "../../artifacts/api-server/src/services/wordpress-sync"
    );
    const res = await createWordPressUser({
      email: "h@example.com",
      firstName: "H",
      lastName: "W",
      role: "ff_healer",
      roles: ["ff_healer", "wholesale_customer"],
    });
    expect(res.success).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.roles).toEqual(["ff_healer", "wholesale_customer"]);
  });

  it("falls back to single role when roles[] omitted (back-compat)", async () => {
    fetchSpy.mockResolvedValueOnce({ ok: true, json: async () => ({ id: 43, username: "d" }) });
    const { createWordPressUser } = await import(
      "../../artifacts/api-server/src/services/wordpress-sync"
    );
    await createWordPressUser({ email: "d@x.com", firstName: "D", lastName: "X", role: "ff_doctor" });
    const body = JSON.parse(fetchSpy.mock.calls[0][1].body);
    expect(body.roles).toEqual(["ff_doctor"]);
  });
});

describe("pushUserToWordPress source contract — create branch", () => {
  const src = readFileSync(
    join(process.cwd(), "artifacts/api-server/src/services/wordpress-sync.ts"),
    "utf8",
  );
  const fn = src.slice(src.indexOf("export async function pushUserToWordPress"));
  const createBranch = fn.slice(0, fn.indexOf("// ===== "));

  it("forwards wpRoles[] into createWordPressUser", () => {
    expect(createBranch).toMatch(/createWordPressUser\(\{[\s\S]*roles:\s*wpRoles[\s\S]*\}\)/);
  });

  it("persists users.wpRoles as the joined full slug list (not the primary slug)", () => {
    expect(createBranch).toMatch(/wpRoles:\s*wpRoles\.join\(","\)/);
    expect(createBranch).not.toMatch(/wpRoles:\s*wpRole,\s*\n/);
  });
});
