import { FileSpreadsheet, Plus, Download } from "lucide-react";
import {
  Globe01,
  UserCheck01,
  UserMinus01,
  XClose,
} from "@untitledui/icons";
import { PageHeader } from "@/components/shared/PageHeader";
import { SearchBar } from "@/components/shared/SearchBar";
import { FilterPill } from "@/components/shared/FilterPill";
import { generateMonthOptions } from "@/utils/dateHelpers";
import { getConsoleKicker } from "@/lib/console";
import { cn } from "@/lib/utils";

export const monthOptions = generateMonthOptions(12).map(o => ({
  value: o.value,
  label: `T${o.value.split("-")[1]}/${o.value.split("-")[0]}`,
}));

interface EmployeePoolToggleProps {
  poolView: "mine" | "global";
  onChange: (view: "mine" | "global") => void;
}

/** PAYSUB-144 toggle — claim-capable roles only; parent gates rendering. */
export function EmployeePoolToggle({ poolView, onChange }: EmployeePoolToggleProps) {
  const buttonClass = (active: boolean) =>
    cn(
      "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold outline-brand transition-all focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2",
      active
        ? "bg-card text-foreground shadow-sm ring-1 ring-inset ring-border/60"
        : "text-muted-foreground hover:text-foreground",
    );
  return (
    <div className="inline-flex shrink-0 items-center rounded-lg border border-border/70 bg-muted/40 p-0.5">
      <button onClick={() => onChange("mine")} className={buttonClass(poolView === "mine")}>
        <UserCheck01 className="h-3.5 w-3.5" aria-hidden="true" />
        Nhân viên của tôi
      </button>
      <button onClick={() => onChange("global")} className={buttonClass(poolView === "global")}>
        <Globe01 className="h-3.5 w-3.5" aria-hidden="true" />
        Tất cả NV
      </button>
    </div>
  );
}

interface EmployeesFilterBarProps {
  poolView: "mine" | "global";
  onPoolViewChange: (view: "mine" | "global") => void;
  canClaim: boolean;
  searchTerm: string;
  onSearchChange: (term: string) => void;
  projects: { id: number; name: string }[];
  projectId: number | null;
  onProjectChange: (id: number | null) => void;
  statusFilter?: "working" | "unassigned";
  onStatusChange: (status: "working" | "unassigned" | undefined) => void;
  month?: string;
  onMonthChange: (month: string | undefined) => void;
  hasFilters: boolean;
  onClearFilters: () => void;
}

/** Console filter bar: pool toggle + search + project/status/month pills. */
export function EmployeesFilterBar({
  poolView,
  onPoolViewChange,
  canClaim,
  searchTerm,
  onSearchChange,
  projects,
  projectId,
  onProjectChange,
  statusFilter,
  onStatusChange,
  month,
  onMonthChange,
  hasFilters,
  onClearFilters,
}: EmployeesFilterBarProps) {
  return (
    <div className="console-filter-bar">
      {canClaim && <EmployeePoolToggle poolView={poolView} onChange={onPoolViewChange} />}

      <SearchBar
        searchTerm={searchTerm}
        onSearchChange={onSearchChange}
        placeholder="Tìm tên, CCCD hoặc số điện thoại..."
        className="w-56 min-w-0 sm:w-64"
      />

      <div className="h-5 w-px bg-border/50 shrink-0 hidden sm:block" />

      {projects.length > 0 && (
        <FilterPill
          value={projectId ? projectId.toString() : "all"}
          onChange={(v) => onProjectChange(v === "all" ? null : parseInt(v))}
          placeholder="Dự án"
          options={projects.map((p) => ({ value: p.id.toString(), label: p.name }))}
        />
      )}

      <FilterPill
        value={statusFilter ?? "all"}
        onChange={(v) => onStatusChange(v === "all" ? undefined : (v as "working" | "unassigned"))}
        placeholder="Trạng thái"
        options={[
          { value: "working", label: "Đang làm việc" },
          { value: "unassigned", label: "Chưa phân công" },
        ]}
      />

      <FilterPill
        value={month ?? "all"}
        onChange={(v) => onMonthChange(v === "all" ? undefined : v)}
        placeholder="Tháng"
        options={monthOptions}
      />

      {hasFilters && (
        <button
          onClick={onClearFilters}
          className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-muted-foreground outline-brand transition-colors hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
        >
          <XClose className="h-3 w-3" aria-hidden="true" />
          Xóa lọc
        </button>
      )}
    </div>
  );
}

interface EmployeePoolBannerProps {
  poolView: "mine" | "global";
  canClaim: boolean;
}

export function EmployeePoolBanner({ poolView, canClaim }: EmployeePoolBannerProps) {
  if (poolView !== "global") return null;
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-info/25 bg-info/5 px-4 py-3">
      <Globe01 className="h-4 w-4 shrink-0 text-info" aria-hidden="true" />
      <p className="typography-body-medium text-foreground/80">
        {canClaim
          ? (<>Toàn bộ nhân viên trong hệ thống. Nhấn <strong>Yêu cầu quản lý</strong> để thêm nhân viên vào danh sách của bạn thay vì tạo mới trùng lặp.</>)
          : "Toàn bộ nhân viên trong hệ thống."}
      </p>
    </div>
  );
}

interface EmployeesPageHeaderProps {
  pathname: string;
  totalRecords: number;
  employeeCount: number;
  isExporting: boolean;
  onExport: () => void;
  canCreateEmployee: boolean;
  onImport: () => void;
  onAdd: () => void;
}

export function EmployeesPageHeader({
  pathname,
  totalRecords,
  employeeCount,
  isExporting,
  onExport,
  canCreateEmployee,
  onImport,
  onAdd,
}: EmployeesPageHeaderProps) {
  return (
    <PageHeader
      kicker={getConsoleKicker(pathname)}
      title="Nhân viên dự án"
      meta={`${(totalRecords ?? employeeCount).toLocaleString("vi-VN")} nhân viên`}
      actions={[
        {
          label: isExporting ? 'Đang xuất...' : 'Xuất Excel',
          onClick: onExport,
          icon: Download,
          variant: 'outline' as const,
          className: isExporting ? 'opacity-50 pointer-events-none' : '',
        },
        // Same write scope as the import API (admin + quanly);
        // ketoan/giamdoc get no dead button.
        ...(canCreateEmployee ? [{
          label: 'Nhập Excel',
          onClick: onImport,
          icon: FileSpreadsheet,
          variant: 'outline' as const,
        }] : []),
        ...(canCreateEmployee ? [{
          label: 'Thêm',
          onClick: onAdd,
          icon: Plus,
          variant: 'default' as const,
        }] : []),
      ]}
    />
  );
}
