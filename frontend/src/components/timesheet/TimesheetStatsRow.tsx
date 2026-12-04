import { cn } from "@/lib/utils";
import { formatFullCurrency } from "@/utils/formatters";
import { formatTimesheetHours } from "@/components/timesheet/utils/timesheetGrouping";

/* ------------------------------------------------------------------ */
/*  TimesheetStatsRow — inline KPI strip inside the filter card        */
/*  (left-aligned, divide-x, clickable pending/approved)              */
/* ------------------------------------------------------------------ */

interface TimesheetStatsRowProps {
  isLoading: boolean;
  totalHours: number;
  totalPay: number;
  pendingCount: number;
  approvedCount: number;
  statusFilter: string;
  onToggleStatus: (status: string) => void;
}

export function TimesheetStatsRow({
  isLoading,
  totalHours,
  totalPay,
  pendingCount,
  approvedCount,
  statusFilter,
  onToggleStatus,
}: TimesheetStatsRowProps) {
  if (isLoading) {
    return (
      <div className="flex items-center gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <div className="h-2.5 w-12 bg-muted rounded animate-pulse" />
            <div className="h-3.5 w-10 bg-muted rounded animate-pulse" />
          </div>
        ))}
      </div>
    );
  }

  const cells = [
    {
      key: "total_hours",
      label: "Tổng giờ",
      value: `${formatTimesheetHours(totalHours)} giờ`,
      active: false,
      onClick: undefined as (() => void) | undefined,
      dot: "",
    },
    {
      key: "total_pay",
      label: "Tổng chi trả",
      value: formatFullCurrency(totalPay),
      active: false,
      onClick: undefined,
      dot: "",
    },
    {
      key: "pending_approval",
      label: "Chờ duyệt",
      value: pendingCount.toLocaleString("vi-VN"),
      active: statusFilter === "pending_approval",
      onClick: pendingCount > 0
        ? () => onToggleStatus(statusFilter === "pending_approval" ? "all" : "pending_approval")
        : undefined,
      dot: pendingCount > 0 ? "bg-amber-400" : "bg-muted-foreground/40",
    },
    {
      key: "approved",
      label: "Đã duyệt",
      value: approvedCount.toLocaleString("vi-VN"),
      active: statusFilter === "approved",
      onClick: approvedCount > 0
        ? () => onToggleStatus(statusFilter === "approved" ? "all" : "approved")
        : undefined,
      dot: approvedCount > 0 ? "bg-green-500" : "bg-muted-foreground/40",
    },
  ];

  return (
    <div className="flex flex-wrap items-center gap-y-1 text-xs leading-[1.45] tabular-nums divide-y divide-border/60 max-sm:w-full sm:divide-y-0 sm:divide-x">
      {cells.map(({ key, label, value, active, onClick, dot }) => {
        const content = (
          <>
            {dot && <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dot)} aria-hidden="true" />}
            <span className="text-muted-foreground">{label}</span>
            <span className={cn("font-semibold", active ? "text-primary" : "text-foreground")}>{value}</span>
          </>
        );
        const className = cn(
          "flex min-w-0 items-center gap-1.5 whitespace-nowrap px-2.5 first:pl-0 last:pr-0 outline-brand transition-colors",
          onClick && "cursor-pointer hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2",
          active && "text-primary",
        );
        if (!onClick) {
          return <div key={key} className={className}>{content}</div>;
        }
        return (
          <button
            key={key}
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={className}
          >
            {content}
          </button>
        );
      })}
    </div>
  );
}
