import { authManager } from '@/lib/auth';
import { hasCapability } from '@/lib/rbac';
import { Timesheet } from '@/types/api/timesheet.types';

/**
 * Permission utilities
 * Handles business rules for role-based actions
 */

export type UserRole = 'admin' | 'quanly' | 'ketoan' | 'nhanvien' | 'giamdoc';

/** Vietnamese display name per role — single source for profile menus. */
export const roleLabel = (userRole?: UserRole | string | null): string => {
  switch (userRole) {
    case 'admin':
      return 'Quản trị viên';
    case 'quanly':
      return 'Quản lý';
    case 'ketoan':
      return 'Kế toán';
    case 'giamdoc':
      return 'Giám đốc';
    default:
      return 'Nhân viên';
  }
};

/**
 * Check if user can edit a timesheet entry
 * Rules (approved timesheets are immutable — reset them first):
 * - Paid timesheets are never editable
 * - Approved timesheets are never editable
 * - Admin can edit pending/rejected timesheets that are not paid
 * - Partner can edit pending/rejected timesheets that are not paid
 */
export const canEditTimesheet = (
  timesheet: Timesheet | { status: string; payment_status?: string },
  userRole?: UserRole | null
): boolean => {
  const role = userRole || authManager.getUserRole();

  if (!hasCapability(role, 'timesheet:edit')) return false;

  // Cannot edit if already paid
  const paymentStatus = 'payment_status' in timesheet ? timesheet.payment_status : undefined;
  if (paymentStatus === 'paid') return false;

  // Approved timesheets are immutable
  if (timesheet.status === 'approved') return false;

  return true;
};

/**
 * Check if user can manage projects
 * Both Admin and Partner have full project management permissions
 */
export const canPartnerManageProject = (userRole?: UserRole | null): boolean =>
  hasCapability(userRole || authManager.getUserRole(), 'projects:manage');

/**
 * Check if user can approve/reject timesheets — single entries, the entry
 * modal's "Duyệt & Lưu", and the pending-selection bulk actions.
 * PRD §4: duyệt bảng công belongs to giamdoc (ketoan is explicitly "KHÔNG
 * duyệt", quanly manages entries only); the admin console keeps full
 * control. Casbin re-enforces the same matrix server-side. The
 * global/destructive ops (approve-all, reset-all, bulk-reset, reject-unpaid,
 * add-to-payroll) stay admin-only via canAdminTimesheetOps.
 */
export const canApproveTimesheet = (userRole?: UserRole | null): boolean =>
  hasCapability(userRole || authManager.getUserRole(), 'timesheet:approve');

/**
 * Check if user can run global/destructive timesheet ops (approve-all,
 * reset-all, bulk-reset, reject-unpaid, add-to-payroll). Admin-only.
 */
export const canAdminTimesheetOps = (userRole?: UserRole | null): boolean =>
  hasCapability(userRole || authManager.getUserRole(), 'timesheet:admin-ops');

/**
 * Check if user can delete timesheets
 * Rules:
 * - Admin can always delete
 * - Partner can delete if not approved or rejected
 */
export const canDeleteTimesheet = (
  timesheet: Timesheet | { status: string },
  userRole?: UserRole | null
): boolean => {
  const role = userRole || authManager.getUserRole();

  if (!hasCapability(role, 'timesheet:delete')) return false;

  // Admin deletes anything; quanly cannot delete approved/rejected entries
  if (role === 'admin') return true;

  return timesheet.status !== 'approved' && timesheet.status !== 'rejected';
};

/**
 * Check if user can view the project list, project detail and project picker
 * surfaces. Owner ruling 29/11 (PAYSUB-133): ketoan holds whole-company read
 * scope — all projects + all employees, the same rows admin sees.
 */
export const canViewProjects = (userRole?: UserRole | null): boolean =>
  hasCapability(userRole || authManager.getUserRole(), 'projects:view');

/**
 * Check if user can view partner employees (list and detail).
 * ketoan/giamdoc hold read-only access; nhanvien has none.
 */
export const canViewEmployees = (userRole?: UserRole | null): boolean =>
  hasCapability(userRole || authManager.getUserRole(), 'employees:view');

/**
 * Check if user can claim employee management (yêu cầu quản lý).
 * Backend grants request-access to admin and quanly only.
 */
export const canClaimEmployee = (userRole?: UserRole | null): boolean =>
  hasCapability(userRole || authManager.getUserRole(), 'employees:claim');

/**
 * Check if user can manage other users (create, edit, reset password,
 * delete). PRD §5.3: admin AND giamdoc hold full user-management writes.
 */
export const canManageUsers = (userRole?: UserRole | null): boolean =>
  hasCapability(userRole || authManager.getUserRole(), 'users:manage');
