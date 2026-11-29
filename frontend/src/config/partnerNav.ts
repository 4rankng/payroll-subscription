/**
 * Partner-portal navigation model (PRD PayrollSubscriptionPRD §4 ma trận
 * Trang × Vai trò). One source of truth for the desktop sidebar and the
 * mobile bottom nav: each item carries the roles allowed to see it.
 */
import type { ComponentType } from "react";
import {
  BookOpen01,
  Briefcase01,
  Calendar,
  FileCheck01,
  Grid01,
  Users01,
} from "@untitledui/icons";
import type { AppRole } from "@/lib/auth";

export interface PartnerNavItem {
  title: string;
  /** Optional shorter label for the mobile bottom nav slot; the desktop sidebar keeps title. */
  shortLabel?: string;
  icon: ComponentType<{ className?: string }>;
  path: string;
  end?: boolean;
  roles: AppRole[];
}

const ALL_STAFF: AppRole[] = ["quanly", "ketoan", "giamdoc"];

export const PARTNER_NAV_ITEMS: PartnerNavItem[] = [
  // Tổng quan is role-split per PRD §5.1/§5.2: quanly keeps the partner
  // mirror dashboard; ketoan/giamdoc land on the fee-insights overview.
  { title: "Tổng quan", icon: Grid01, path: "/dashboard", end: true, roles: ["quanly"] },
  { title: "Tổng quan", icon: Grid01, path: "/dashboard", end: true, roles: ["ketoan", "giamdoc"] },
  { title: "Người dùng", icon: Users01, path: "/users", end: true, roles: ["giamdoc"] },
  { title: "Dự án", icon: Briefcase01, path: "/projects", roles: ALL_STAFF },
  { title: "Nhân viên", icon: Users01, path: "/employees", roles: ALL_STAFF },
  { title: "Bảng công", icon: Calendar, path: "/timesheet", end: true, roles: ALL_STAFF },
  // Rebuilt payroll payment history; canonical
  // /payment-history shared by all staff roles plus admin. The short
  // mobile label keeps the bottom-nav slot from truncating the title.
  { title: "Lịch sử trả lương", shortLabel: "Lịch sử", icon: FileCheck01, path: "/payment-history", roles: ["quanly", "ketoan", "giamdoc", "admin"] },
  // Company transfer ledger + sao kê export/email.
  { title: "Sổ cái", icon: BookOpen01, path: "/ledger", end: true, roles: ["ketoan", "giamdoc"] },
];

export const partnerNavItems = (role?: string): PartnerNavItem[] =>
  PARTNER_NAV_ITEMS.filter((item) => role !== undefined && item.roles.includes(role as AppRole));

/** Visible bottom-nav tabs per PAYSUB-57; the rest overflows into "Thêm". */
export const MOBILE_TAB_BUDGET = 4;

/** The four pages every staff role shares — the visible mobile tabs
 * (PAYSUB-69/74): role extras overflow into the "Thêm" sheet regardless of
 * sidebar order so each 9px label keeps a wide-enough slot down to 320px. */
const MOBILE_TAB_PATHS = ['/dashboard', '/projects', '/employees', '/timesheet'];

/**
 * Mobile bottom-nav split (PAYSUB-57): shared pages lead the visible tabs,
 * everything else overflows into the "Thêm" sheet. Desktop sidebar order is
 * untouched.
 */
export const partnerNavBuckets = (
  role?: string
): { tabs: PartnerNavItem[]; overflow: PartnerNavItem[] } => {
  const items = partnerNavItems(role);
  const ordered = [
    ...items.filter((item) => MOBILE_TAB_PATHS.includes(item.path)),
    ...items.filter((item) => !MOBILE_TAB_PATHS.includes(item.path)),
  ];
  return {
    tabs: ordered.slice(0, MOBILE_TAB_BUDGET),
    overflow: ordered.slice(MOBILE_TAB_BUDGET),
  };
};
