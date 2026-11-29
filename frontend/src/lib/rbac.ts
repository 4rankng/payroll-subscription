import type { ReactNode } from "react";
import { useAuth } from "@/contexts";
import { authManager, type AppRole } from "@/lib/auth";

/**
 * RBAC capability matrix — the single frontend source of truth for
 * "which role may do X", mirroring the PRD §4 role matrix and the casbin
 * policy (backend authority: JWT middleware for Authn, casbin model + policy
 * CSV with deny-overrides for Authz). Components and services MUST read a
 * capability from here instead of comparing role strings inline — PAYSUB-86
 * (quanly could approve) is what role-string drift looks like in practice.
 *
 * Rows carry their PRD §4 citation. When a capability's answer is not in the
 * PRD, do not invent it here — route-level guards own page access; this
 * matrix owns action capabilities only.
 */
export type Capability =
  // Create/edit own-company entries and run the BCC/import flows.
  | "timesheet:edit"
  // Duyệt/loại công: single entries, the entry modal's "Duyệt & Lưu", the
  // pending-selection bulk banner. PRD §4: giamdoc approves; ketoan is
  // explicitly "KHÔNG duyệt"; quanly manages entries only.
  | "timesheet:approve"
  // Global/destructive timesheet ops: approve-all, reset-all, bulk-reset,
  // reject-unpaid, add-to-payroll. Admin console only.
  | "timesheet:admin-ops"
  // Delete a timesheet entry (status checks stay at the call site).
  | "timesheet:delete"
  // Create/edit projects.
  | "projects:manage"
  // List/view projects — the /projects surfaces, project pickers and the
  // partner summary counts. Owner ruling 29/11 (PAYSUB-133): ketoan is
  // whole-company read scope (all projects + all employees, the same rows
  // admin sees), so read is its own capability, separate from projects:manage.
  | "projects:view"
  // List/view employees (read-only for oversight roles).
  | "employees:view"
  // Claim employee management (yêu cầu quản lý).
  | "employees:claim"
  // Manage employee records and project assignments (sửa/gán/xóa phân công).
  // KB "Vai trò & phân quyền" (phán quyết 29/11): Nhân viên is not read-only
  // for giamdoc — full employee management alongside admin/quanly.
  | "employees:manage"
  // User directory management: create, edit, reset password, delete
  // (PRD §5.3: admin AND giamdoc).
  | "users:manage";

/**
 * PRD §4 role matrix. Keep every row commented with its PRD line so drift
 * shows up as a doc conflict, not a silent gate change.
 */
export const ROLE_CAPABILITIES: Record<AppRole, readonly Capability[]> = {
  // PRD §4: admin — "Toàn quyền: Thiết lập, cấu hình phí K, người dùng,
  // vận hành hệ thống."
  admin: [
    "timesheet:edit",
    "timesheet:approve",
    "timesheet:admin-ops",
    "timesheet:delete",
    "projects:manage",
    "projects:view",
    "employees:view",
    "employees:claim",
    "employees:manage",
    "users:manage",
  ],
  // PRD §4: quanly — "dự án, nhân viên, bảng công" (manages entries;
  // approval belongs to giamdoc, not quanly).
  quanly: [
    "timesheet:edit",
    "timesheet:delete",
    "projects:manage",
    "projects:view",
    "employees:view",
    "employees:claim",
    "employees:manage",
  ],
  // PRD §4: ketoan — "Quyền đọc rộng như giamdoc ... KHÔNG duyệt bảng công".
  // Owner ruling 29/11 (PAYSUB-133): read scope is whole-company — ALL
  // projects + ALL employees, the same rows admin sees.
  ketoan: ["projects:view", "employees:view"],
  // PRD §4: giamdoc — "Duyệt bảng công" + user directory full control
  // (PRD §5.3) + employee management per KB "Vai trò & phân quyền" (29/11).
  giamdoc: ["timesheet:approve", "projects:view", "employees:view", "employees:manage", "users:manage"],
  // PRD §4: nhanvien — "Chỉ xem lịch sử trả lương của chính mình".
  nhanvien: [],
};

/**
 * Pure capability check — safe outside React (services layer, route guards).
 * Unknown/missing roles hold no capabilities.
 */
export const hasCapability = (
  role: AppRole | string | null | undefined,
  capability: Capability,
): boolean => {
  if (!role) return false;
  return (ROLE_CAPABILITIES[role as AppRole] ?? []).includes(capability);
};

/**
 * React binding for render gates: `useCan("timesheet:approve")`. Falls back
 * to authManager when the auth context has not hydrated the user yet.
 */
export const useCan = (capability: Capability): boolean => {
  const { user } = useAuth();
  return hasCapability(user?.role ?? authManager.getUserRole(), capability);
};

/**
 * Render gate: `<Can cap="timesheet:approve">{children}</Can>` renders its
 * children only when the current role holds the capability, otherwise
 * `fallback` (default nothing).
 */
export const Can = ({
  cap,
  children,
  fallback = null,
}: {
  cap: Capability;
  children?: ReactNode;
  fallback?: ReactNode;
}): ReactNode => (useCan(cap) ? children : fallback);
