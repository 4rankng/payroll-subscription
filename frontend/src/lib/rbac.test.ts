import { describe, expect, it } from "vitest";
import { hasCapability, ROLE_CAPABILITIES, type Capability } from "./rbac";

/**
 * Locks the PRD §4 role matrix (PAYSUB-87): each row below is the PRD's
 * answer for the capability. PAYSUB-86 (quanly could approve) was row drift;
 * these assertions make the next drift a red test instead of a support ticket.
 */
describe("ROLE_CAPABILITIES (PRD §4 matrix)", () => {
  const holds = (role: keyof typeof ROLE_CAPABILITIES, cap: Capability) =>
    ROLE_CAPABILITIES[role].includes(cap);

  it("admin is toan quyen — full matrix", () => {
    expect(holds("admin", "timesheet:edit")).toBe(true);
    expect(holds("admin", "timesheet:approve")).toBe(true);
    expect(holds("admin", "timesheet:admin-ops")).toBe(true);
    expect(holds("admin", "timesheet:delete")).toBe(true);
    expect(holds("admin", "projects:manage")).toBe(true);
    expect(holds("admin", "employees:view")).toBe(true);
    expect(holds("admin", "employees:claim")).toBe(true);
    expect(holds("admin", "users:manage")).toBe(true);
  });

  it("quanly manages entries and projects but never approves", () => {
    expect(holds("quanly", "timesheet:edit")).toBe(true);
    expect(holds("quanly", "timesheet:delete")).toBe(true);
    expect(holds("quanly", "projects:manage")).toBe(true);
    expect(holds("quanly", "employees:view")).toBe(true);
    expect(holds("quanly", "employees:claim")).toBe(true);
    // PAYSUB-86: PRD §4 — approval belongs to giamdoc, not quanly.
    expect(holds("quanly", "timesheet:approve")).toBe(false);
    expect(holds("quanly", "timesheet:admin-ops")).toBe(false);
    expect(holds("quanly", "users:manage")).toBe(false);
  });

  it("ketoan reads widely and KHONG duyet bang cong", () => {
    expect(holds("ketoan", "employees:view")).toBe(true);
    // PRD §4: ketoan explicitly "KHÔNG duyệt bảng công".
    expect(holds("ketoan", "timesheet:approve")).toBe(false);
    expect(holds("ketoan", "timesheet:edit")).toBe(false);
    expect(holds("ketoan", "timesheet:admin-ops")).toBe(false);
    expect(holds("ketoan", "users:manage")).toBe(false);
  });

  it("giamdoc duyệt bảng công and manages the user directory", () => {
    expect(holds("giamdoc", "timesheet:approve")).toBe(true);
    expect(holds("giamdoc", "users:manage")).toBe(true);
    expect(holds("giamdoc", "employees:view")).toBe(true);
    // Oversight role — no entry management, no destructive ops.
    expect(holds("giamdoc", "timesheet:edit")).toBe(false);
    expect(holds("giamdoc", "timesheet:admin-ops")).toBe(false);
    expect(holds("giamdoc", "projects:manage")).toBe(false);
  });

  it("nhanvien holds no capabilities — self-service only", () => {
    expect(ROLE_CAPABILITIES.nhanvien).toHaveLength(0);
  });

  it("hasCapability rejects missing and unknown roles", () => {
    expect(hasCapability(null, "timesheet:approve")).toBe(false);
    expect(hasCapability(undefined, "employees:view")).toBe(false);
    expect(hasCapability("intruder", "timesheet:approve")).toBe(false);
    expect(hasCapability("giamdoc", "timesheet:approve")).toBe(true);
  });
});
