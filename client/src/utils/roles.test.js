import { describe, it, expect } from "vitest";
import { homePath, roleLabel, isAdminRole } from "./roles";

describe("roles", () => {
  it("sends each role to its own home", () => {
    expect(homePath("candidate")).toBe("/my");
    expect(homePath("admin")).toBe("/admin");
    expect(homePath("super_admin")).toBe("/admin");
    expect(homePath("trainer")).toBe("/");
  });
  it("names roles for people", () => {
    expect(roleLabel("super_admin")).toBe("Super Admin");
    expect(roleLabel("whatever")).toBe("Trainer");
  });
  it("treats admin and super admin as admins", () => {
    expect(isAdminRole("admin")).toBe(true);
    expect(isAdminRole("super_admin")).toBe(true);
    expect(isAdminRole("trainer")).toBe(false);
  });
});
