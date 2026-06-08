import { describe, it, expect } from "vitest";
import { mapWpRoleToAppRole as serverMap } from "../../artifacts/api-server/src/services/wordpress-sync";
import { resolveAppRole as clientResolve } from "../../artifacts/ffpma/src/lib/role-utils";

describe("compound role precedence — healer_wholesaler wins over doctor (server + client)", () => {
  const cases: Array<[string[], string]> = [
    [["ff_doctor", "ff_healer", "wholesale_customer"], "healer_wholesaler"],
    [["ff_healer", "wholesale_customer", "ff_doctor"], "healer_wholesaler"],
    [["physician", "ff_healer", "wholesale_customer"], "healer_wholesaler"],
    [["ff_doctor", "ff_healer"],                       "doctor"],
    [["ff_doctor", "wholesale_customer"],              "doctor"],
    [["ff_healer", "wholesale_customer"],              "healer_wholesaler"],
  ];
  it.each(cases)("server: %j -> %s", (wp, expected) => {
    expect(serverMap(wp)).toBe(expected);
  });
  it.each(cases)("client: %j -> %s", (wp, expected) => {
    expect(clientResolve(wp)).toBe(expected);
  });
});

import { mapWpRoleToAppRole } from "../../artifacts/api-server/src/services/wordpress-sync";

// Task #310 — first-class role matrix. The headline regression we
// keep tripping over is a healer who is also a wholesale_customer
// being silently downgraded to plain "healer" (or to "clinic"),
// which charges them the wrong tier price. These tests pin the
// resolver so future changes can't quietly re-break it.
describe("mapWpRoleToAppRole (server)", () => {
  it("returns admin for administrator", () => {
    expect(mapWpRoleToAppRole(["administrator"])).toBe("admin");
    expect(mapWpRoleToAppRole(["admin", "customer"])).toBe("admin");
  });

  it("returns shop_manager", () => {
    expect(mapWpRoleToAppRole(["shop_manager"])).toBe("shop_manager");
  });

  it("returns tricia for the tricia distro role", () => {
    expect(mapWpRoleToAppRole(["tricia"])).toBe("tricia");
  });

  it("returns doctor for ff_doctor / doctor / um_doctor", () => {
    expect(mapWpRoleToAppRole(["ff_doctor"])).toBe("doctor");
    expect(mapWpRoleToAppRole(["doctor"])).toBe("doctor");
    expect(mapWpRoleToAppRole(["um_doctor"])).toBe("doctor");
  });

  it("returns healer for ff_healer alone", () => {
    expect(mapWpRoleToAppRole(["ff_healer"])).toBe("healer");
    expect(mapWpRoleToAppRole(["healer"])).toBe("healer");
  });

  it("returns healer_wholesaler when ff_healer + wholesale_customer are both present", () => {
    expect(mapWpRoleToAppRole(["ff_healer", "wholesale_customer"]))
      .toBe("healer_wholesaler");
    expect(mapWpRoleToAppRole(["wholesale_customer", "healer"]))
      .toBe("healer_wholesaler");
  });

  it("returns clinic for ff_clinic / clinic_owner", () => {
    expect(mapWpRoleToAppRole(["ff_clinic"])).toBe("clinic");
    expect(mapWpRoleToAppRole(["clinic_owner"])).toBe("clinic");
  });

  it("treats lone wholesale_customer as clinic (no healer slug)", () => {
    expect(mapWpRoleToAppRole(["wholesale_customer"])).toBe("clinic");
  });

  it("returns info_member for info_only_member", () => {
    expect(mapWpRoleToAppRole(["info_only_member"])).toBe("info_member");
    expect(mapWpRoleToAppRole(["info_member"])).toBe("info_member");
  });

  it("falls back to member for an unknown role", () => {
    expect(mapWpRoleToAppRole(["customer"])).toBe("member");
    expect(mapWpRoleToAppRole([])).toBe("member");
  });

  it("admin beats every other role", () => {
    expect(mapWpRoleToAppRole(["administrator", "ff_healer", "wholesale_customer"]))
      .toBe("admin");
  });
});
