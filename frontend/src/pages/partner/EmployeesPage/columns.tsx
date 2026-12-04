import { format } from "date-fns";
import { AlertTriangle } from "lucide-react";
import {
  Bank,
  Clock,
  CreditCard01,
  PhoneCall01,
  UserMinus01,
  UserPlus01,
} from "@untitledui/icons";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  Employee,
  getEmployeeProjects,
  getEmployeeProjectCount,
  hasCompleteBankDetails,
} from "@/types/api/employee.types";
import { cn } from "@/lib/utils";
import type { ColumnDef } from "@tanstack/react-table";

export const SCHEDULE_STYLES: Record<string, string> = {
  weekly: "bg-info/10 text-info border-info/30",
  monthly: "bg-primary/10 text-primary border-primary/30",
  flexible: "bg-success/10 text-success border-success/30",
};

export const SCHEDULE_LABELS: Record<string, string> = {
  weekly: "lương tuần",
  monthly: "lương tháng",
  flexible: "linh động",
};

export interface PartnerEmployeeColumnActions {
  poolView: "mine" | "global";
  canClaim: boolean;
  claimPending: boolean;
  onClaim: (employee: Employee) => void;
  onEmployeeClick: (employee: Employee) => void;
  onOpenTimesheet: (employee: Employee) => void;
  onRemove: (employee: Employee) => void;
}

/** Inline columns for the partner employee directory (mine + global pools). */
export function buildPartnerEmployeeColumns({
  poolView,
  canClaim,
  claimPending,
  onClaim,
  onEmployeeClick,
  onOpenTimesheet,
  onRemove,
}: PartnerEmployeeColumnActions): ColumnDef<Employee>[] {
  return [
    // Global-pool view: management status + claim action replaces bank column
    ...(poolView === "global"
      ? [{
          id: "managed_by",
          header: "Quản lý",
          size: 220,
          minSize: 190,
          accessorFn: (row: Employee) => row.creator_name || "",
          cell: ({ row }: { row: { original: Employee } }) => {
            const employee = row.original;
            const accessible = employee.is_accessible;
            return (
              <div className="flex items-center justify-between gap-3 min-w-0">
                <div className="min-w-0">
                  <span className="text-[12px] leading-[1.35] text-foreground/80 truncate block" title={employee.creator_name}>
                    {employee.creator_name || "—"}
                  </span>
                  <span className="typography-label-medium text-muted-foreground">
                    {employee.created_at
                      ? format(new Date(employee.created_at), 'dd/MM/yyyy')
                      : ""}
                  </span>
                </div>
                {!accessible && canClaim ? (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onClaim(employee);
                    }}
                    disabled={claimPending}
                    className="inline-flex items-center gap-1.5 shrink-0 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground outline-brand transition-colors hover:bg-primary/90 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:opacity-50"
                  >
                    <UserPlus01 className="h-3.5 w-3.5" aria-hidden="true" />
                    Yêu cầu quản lý
                  </button>
                ) : null}
              </div>
            );
          },
        } satisfies ColumnDef<Employee>]
      : []),
    {
      accessorKey: "fullname",
      header: "Nhân viên",
      // Widths follow content (PAYSUB-99): no size hint → the browser's
      // auto layout sizes the column to its values instead of a fixed
      // oversized slot.
      size: 0,
      cell: ({ row }) => {
        const employee = row.original;
        const pendingCount = employee.timesheet_summary?.pending_timesheets ?? 0;
        const bankOk = hasCompleteBankDetails(employee);
        // In the global pool, bank fields are deliberately masked until this
        // partner manages the employee. Masked data is not missing data.
        const showBankWarning = employee.is_accessible !== false && !bankOk;
        return (
          <div
            className="flex items-center gap-3 cursor-pointer -mx-2 px-2 py-2 rounded-xl transition-all hover:bg-primary/5 min-w-0 group"
            onClick={(e) => {
              e.stopPropagation();
              onEmployeeClick(employee);
            }}
          >
            <UserAvatar name={employee.fullname} email={employee.email} cccd={employee.cccd} size="md" />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[12px] leading-[1.35] font-bold text-foreground truncate group-hover:text-primary transition-colors">
                  {employee.fullname}
                </span>
                {pendingCount > 0 && (
                  <TooltipProvider delayDuration={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenTimesheet(employee);
                          }}
                          className="inline-flex items-center gap-0.5 shrink-0 text-xs font-semibold text-warning bg-warning/10 border border-warning/30 rounded px-1.5 py-0.5 outline-brand hover:bg-warning/20 transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
                        >
                          <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                          {pendingCount}
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="text-xs">
                        {pendingCount} bảng công chờ duyệt
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
                {showBankWarning && (
                  <TooltipProvider delayDuration={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex items-center gap-1 shrink-0 rounded-full border border-amber-200 bg-amber-50 px-1.5 py-px text-[11px] font-semibold leading-[1.35] text-amber-700">
                          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                          Thiếu NH
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="text-xs">
                        Chưa cập nhật tài khoản ngân hàng
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
              </div>
              <div className="flex items-center gap-2.5 text-muted-foreground">
                <div className="flex items-center gap-1">
                  <CreditCard01 className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span className="typography-label-medium font-mono truncate">{employee.cccd}</span>
                </div>
                {employee.mobile && (
                  <div className="flex items-center gap-1">
                    <PhoneCall01 className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="typography-label-medium tabular-nums">{employee.mobile}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      id: "project_info",
      header: "Dự án",
      // Content-sized (PAYSUB-99) — the 320px hint made this column hog
      // the slack while most values are a project code and a position.
      size: 0,
      accessorFn: (row) => {
        const projects = getEmployeeProjects(row);
        return projects.length > 0 ? projects[0].name : "";
      },
      cell: ({ row }) => {
        const employee = row.original;
        const projects = getEmployeeProjects(employee);
        const projectCount = getEmployeeProjectCount(employee);

        if (projectCount === 0) {
          return (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground px-2 py-1 rounded-lg bg-muted/45">
              Chưa phân công
            </span>
          );
        }

        const first = projects[0];
        const more = projectCount - 1;

        return (
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[12px] leading-[1.35] text-foreground truncate">
                {first.name}
              </span>
              {first.payment_schedule && !first.last_date && (
                <span className={cn(
                  "inline-flex items-center px-1.5 py-px rounded-md text-xs font-semibold border shrink-0",
                  SCHEDULE_STYLES[first.payment_schedule],
                )}>
                  {SCHEDULE_LABELS[first.payment_schedule]}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="typography-label-medium text-muted-foreground font-mono truncate">
                {first.code}
                {first.position && ` · ${first.position}`}
              </span>
              {more > 0 && (
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex items-center justify-center h-4 min-w-[1.25rem] px-1 rounded text-xs font-bold bg-primary/5 text-primary border border-primary/10 shrink-0">
                        +{more}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="text-xs max-w-[200px]">
                      {projects.slice(1).map(p => p.name).join(', ')}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>
          </div>
        );
      },
    },
    ...(poolView !== "global" ? [{
      id: "bank",
      header: "Ngân hàng",
      // Content-sized (PAYSUB-99) — branch names are short; the fixed slot
      // stole width from the neighbouring columns.
      size: 0,
      accessorFn: (row) => row.bank?.branch_name || "",
      cell: ({ row }) => {
        const employee = row.original;
        const branch = employee.bank?.branch_name;
        if (!branch) return <span className="text-muted-foreground">—</span>;
        return (
          <div className="space-y-0.5 min-w-0">
            <div className="flex items-center gap-2">
              <div className="flex h-5 w-5 items-center justify-center rounded bg-primary/5 border border-primary/10 shrink-0">
                <Bank className="h-2.5 w-2.5 text-primary" aria-hidden="true" />
              </div>
              <span className="text-[12px] leading-[1.35] text-foreground/80 truncate" title={branch}>
                {branch}
              </span>
            </div>
            {employee.bank_account_number && (
              <span className="typography-label-medium text-muted-foreground tabular-nums pl-7 truncate block">
                {employee.bank_account_number}
              </span>
            )}
          </div>
        );
      },
    } satisfies ColumnDef<Employee>] : []),
    {
      accessorKey: "created_at",
      header: "Ngày tạo",
      size: 110,
      cell: ({ row }) => (
        <span className="text-[12px] leading-[1.35] text-muted-foreground tabular-nums">
          {row.original.created_at
            ? format(new Date(row.original.created_at), 'dd/MM/yyyy')
            : "—"}
        </span>
      ),
    },
    // Scoped view only: "Xóa khỏi danh sách của tôi" on every row of the
    // view (PAYSUB-134) — the action drops the partner's claim and excludes
    // the row from their own view, so created and project-visible rows leave
    // too. Other users' views and the employee record are untouched.
    ...(poolView === "mine" && canClaim
      ? [{
          id: "list_actions",
          header: "",
          size: 64,
          minSize: 56,
          enableSorting: false,
          cell: ({ row }: { row: { original: Employee } }) => {
            const employee = row.original;
            return (
              <div className="flex justify-end">
                <TooltipProvider delayDuration={200}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={`Xóa ${employee.fullname} khỏi danh sách của tôi`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemove(employee);
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground outline-brand cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
                      >
                        <UserMinus01 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="left" className="text-xs">
                      Xóa khỏi danh sách của tôi
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            );
          },
        } satisfies ColumnDef<Employee>]
      : []),
  ];
}
