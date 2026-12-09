import { format } from "date-fns";
import { ColumnDef } from "@tanstack/react-table";
import {
  Employee,
  getEmployeeProjects,
  getEmployeeProjectCount,
  hasCompleteBankDetails,
  VIETNAMESE_EMPLOYEE_LABELS,
} from "@/types/api/employee.types";
import { UserAvatar } from "@/components/ui/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { MapPin, Phone, Landmark, AlertTriangle, CreditCard } from "lucide-react";
import {
  Bank,
  Clock,
  CreditCard01,
  PhoneCall01,
  UserMinus01,
  UserPlus01,
} from "@untitledui/icons";
import { formatVietnameseDate } from "@/utils/vietnamese";
import { authManager } from "@/lib/auth";
import { cn } from "@/lib/utils";

// Admin preset schedule badges.
const SCHEDULE_STYLES: Record<string, string> = {
  weekly: "bg-sky-50 text-sky-700 border-sky-200/80",
  monthly: "bg-teal-50 text-teal-700 border-teal-200/80",
  flexible: "bg-emerald-50 text-emerald-700 border-emerald-200/80",
};

// Partner console preset schedule badges (console token bridge hues).
const PARTNER_SCHEDULE_STYLES: Record<string, string> = {
  weekly: "bg-info/10 text-info border-info/30",
  monthly: "bg-primary/10 text-primary border-primary/30",
  flexible: "bg-success/10 text-success border-success/30",
};

const PARTNER_SCHEDULE_LABELS: Record<string, string> = {
  weekly: "lương tuần",
  monthly: "lương tháng",
  flexible: "linh động",
};

export interface AdminEmployeeColumnsDeps {
  role?: "admin";
  onRowClick: (employee: Employee) => void;
}

export interface PartnerEmployeeColumnsDeps {
  role: "partner";
  onRowClick: (employee: Employee) => void;
  poolView: "mine" | "global";
  canClaim: boolean;
  claimPending: boolean;
  onClaim: (employee: Employee) => void;
  onOpenTimesheet: (employee: Employee) => void;
  onRemove: (employee: Employee) => void;
}

export type EmployeeColumnsDeps = AdminEmployeeColumnsDeps | PartnerEmployeeColumnsDeps;

/**
 * Parameterized column-config factory for the employee directory tables.
 * Both desktop surfaces (admin console + partner console) consume it; the
 * two mobile surfaces share EmployeeMobileCard instead of column configs.
 * Each role preset keeps its own visual contract — admin default table
 * typography vs the partner console 12px cells, claim/remove actions, and
 * the global-pool management column.
 */
export const createEmployeeColumns = (
  deps: EmployeeColumnsDeps,
): ColumnDef<Employee>[] => {
  if (deps.role === "partner") {
    return buildPartnerEmployeeColumns(deps);
  }

  const { onRowClick } = deps;
  return [
    {
      id: "employee_info",
      accessorKey: "fullname",
      header: "Nhân viên",
      size: 340,
      minSize: 300,
      cell: ({ row }) => {
        const employee = row.original;
        const bankOk = hasCompleteBankDetails(employee);
        return (
          <div
            className="flex items-center gap-3 cursor-pointer -mx-2 px-2 py-1.5 rounded-lg transition-colors hover:bg-accent/30 min-w-0 group"
            onClick={(e) => {
              e.stopPropagation();
              onRowClick(employee);
            }}
          >
            <UserAvatar
              size="md"
              name={employee.fullname}
              username={employee.username}
              cccd={employee.cccd}
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2">
                <p className="typography-body-medium font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                  {employee.fullname}
                </p>
                {!bankOk && (
                  <TooltipProvider delayDuration={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <AlertTriangle className="h-3 w-3 text-amber-700 shrink-0" />
                      </TooltipTrigger>
                      <TooltipContent side="top" className="text-xs">
                        Thiếu thông tin ngân hàng
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                )}
              </div>
              <div className="flex items-center gap-3 text-muted-foreground">
                <div className="flex items-center gap-1">
                  <CreditCard className="h-3 w-3 shrink-0" />
                  <span className="typography-label-medium font-mono">{employee.cccd}</span>
                </div>
                {employee.mobile && (
                  <div className="flex items-center gap-1">
                    <Phone className="h-3 w-3 shrink-0" />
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
      id: "projects",
      accessorKey: "project_name",
      header: "Dự án",
      size: 320,
      minSize: 260,
      cell: ({ row }) => {
        const employee = row.original;
        const projects = getEmployeeProjects(employee);
        const projectCount = getEmployeeProjectCount(employee);

        if (projectCount === 0) {
          return (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground px-2 py-1 rounded-md bg-muted/30">
              Chưa phân công
            </span>
          );
        }

        const first = projects[0];
        const more = projectCount - 1;

        return (
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <span className="typography-body-medium text-foreground truncate">
                {first.name}
              </span>
              {first.payment_schedule && (
                <span className={cn(
                  "inline-flex items-center px-1.5 py-px rounded text-xs font-semibold border shrink-0",
                  PARTNER_SCHEDULE_STYLES[first.payment_schedule],
                )}>
                  {VIETNAMESE_EMPLOYEE_LABELS.schedule[first.payment_schedule]}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <span className="typography-label-medium text-muted-foreground font-mono truncate">
                {first.code}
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
    {
      id: "bank",
      accessorKey: "bank_name",
      header: "Ngân hàng",
      size: 220,
      minSize: 180,
      cell: ({ row }) => {
        const employee = row.original;
        const branch = employee.bank?.branch_name;
        if (!branch) {
          return <span className="text-muted-foreground">—</span>;
        }
        return (
          // Shipmate-uiux doctrine: wrap full — no hard clip, no
          // ellipsis. Long bank names (e.g. "Nông nghiệp và Phát triển Nông thôn")
          // flow onto extra lines instead of being cut mid-word.
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-6 w-6 items-center justify-center rounded bg-primary/5 border border-primary/10 shrink-0">
              <Landmark className="h-3 w-3 text-primary" />
            </div>
            <span className="typography-body-medium text-foreground/80 break-words min-w-0">
              {branch}
            </span>
          </div>
        );
      },
    },
    {
      accessorKey: "created_at",
      header: "Ngày tạo",
      size: 110,
      minSize: 96,
      cell: ({ row }) => {
        const date = row.getValue("created_at") as string;
        return (
          <span className="typography-body-medium text-muted-foreground tabular-nums">
            {date ? formatVietnameseDate(date) : "—"}
          </span>
        );
      },
    },
  ];
};

const buildPartnerEmployeeColumns = ({
  poolView,
  canClaim,
  claimPending,
  onClaim,
  onRowClick,
  onOpenTimesheet,
  onRemove,
}: PartnerEmployeeColumnsDeps): ColumnDef<Employee>[] => {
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
                {/* Claim affordance on every row the quanly does not already
                    manage: accessibility alone must not hide it — rows visible
                    via project shares are accessible yet unclaimed, which left
                    the banner's "Nhấn Yêu cầu quản lý" instruction with no
                    button to press. Own creations (created_by === me) and
                    already-claimed rows (is_claimed) are managed by
                    definition. The claim API is idempotent server-side. */}
                {canClaim && employee.is_claimed !== true && employee.created_by !== authManager.getUserId() ? (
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
              onRowClick(employee);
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
                  PARTNER_SCHEDULE_STYLES[first.payment_schedule],
                )}>
                  {PARTNER_SCHEDULE_LABELS[first.payment_schedule]}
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
};

export default createEmployeeColumns;
