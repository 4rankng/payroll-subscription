import { useState, useEffect, useCallback, useMemo } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { TimesheetPageHeaderMobile } from "@/components/timesheet/mobile/TimesheetPageHeaderMobile";
import { ChuyenLoDialog } from "@/components/timesheet/ChuyenLoDialog";
import { NhapKQDialog } from "@/components/timesheet/NhapKQDialog";
import { canUploadTransferResult } from "@/utils/transfer-upload-permission";
import { TimesheetDisplaySection } from "@/components/timesheet/TimesheetDisplaySection";
import { BCCUploadModal } from "@/components/timesheet/BCCUploadModal";
import { UploadHistorySheet } from "@/components/timesheet/UploadHistorySheet";
import { RejectUnpaidTimesheetsDialog } from "@/components/timesheet/RejectUnpaidTimesheetsDialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { MobilePageShell } from "@/components/shared/MobilePageShell";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts";
import { toast } from "@/components/ui/sonner";
import { useTimesheetManagement } from "@/hooks/timesheet/useTimesheetManagement";
import { useTimesheetModals, useModalNavigation } from "@/hooks/useModalNavigation";
import { MODAL_IDS } from "@/constants/modalRegistry";
import { useTimesheetStatsConfig } from "@/hooks/useTimesheetStatsConfig";
import {
  useApproveAllTimesheets,
  useResetAllTimesheets,
  useTimesheetSummary,
} from "@/hooks/api/useTimesheets";
import { MobileTimesheetEntry } from "@/components/sheets/timesheet-entry/mobile/MobileTimesheetEntry";
import { createProjectBulkApprovalContent } from "@/utils/timesheetBulkHelpers";
import { parseTimesheetStatusFilter, type TimesheetStatusFilter } from "@/utils/timesheetFilterHelpers";
import type { Timesheet } from "@/types/api/timesheet.types";

interface StatCell {
  label: string;
  value: number;
  accent?: boolean;
  /** Amber pending semantics (PAYSUB-93): pending counts read as actionable
   *  filter chips, not teal highlights. */
  tone?: 'amber';
  isPressed?: boolean;
  onClick?: () => void;
}

/** PAYSUB-61: one dense row of stat cells (small type) replaces the stacked
 *  stat cards — same figures, same filter taps, one line of vertical space. */
function StatsStrip({ cells }: { cells: StatCell[] }) {
  return (
    <div className="flex items-stretch divide-x divide-border/60 overflow-x-auto rounded-2xl border border-border/40 bg-card [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {cells.map((cell) => {
        const content = (
          <>
            <span
              className={cn(
                "w-full break-words text-center font-display text-[13px] font-extrabold tabular-nums leading-tight tracking-tight",
                cell.tone === "amber"
                  ? "text-amber-700 dark:text-amber-400"
                  : cell.accent
                    ? "text-primary"
                    : "text-foreground",
              )}
            >
              {cell.value.toLocaleString("vi-VN")}
            </span>
            <span className="mt-0.5 w-full break-words px-0.5 text-center text-[11px] font-medium leading-tight text-muted-foreground">
              {cell.label}
            </span>
          </>
        );
        const cellClassName = cn(
          "flex min-h-11 min-w-[88px] shrink-0 snap-start flex-col items-center justify-center gap-0.5 px-2 py-1.5 transition-colors",
          cell.tone === "amber"
            ? cell.isPressed
              ? "bg-amber-500/20"
              : "bg-amber-500/[0.07]"
            : cell.isPressed
              ? "bg-primary/10"
              : cell.accent
                ? "bg-primary/5"
                : "bg-card",
          cell.onClick && "cursor-pointer hover:bg-muted/50 active:bg-muted/80",
        );
        return cell.onClick ? (
          <button
            key={cell.label}
            type="button"
            aria-pressed={cell.isPressed}
            onClick={cell.onClick}
            className={cn(cellClassName, cell.isPressed && "font-semibold")}
          >
            {content}
          </button>
        ) : (
          <div key={cell.label} className={cellClassName}>
            {content}
          </div>
        );
      })}
    </div>
  );
}

export default function TimesheetPageMobile() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  // Provider/hook role semantics preserved from the pre-merge pages
  // Admin → 'admin'; every partner role → 'quanly'.
  const userRole: "admin" | "quanly" = isAdmin ? "admin" : "quanly";

  const [bccUploadOpen, setBccUploadOpen] = useState(false);
  const [bccHistoryOpen, setBccHistoryOpen] = useState(false);
  const [chuyenLoOpen, setChuyenLoOpen] = useState(false);
  const [nhapKQOpen, setNhapKQOpen] = useState(false);
  // Admin-only global flows
  const [bulkApproveDialogOpen, setBulkApproveDialogOpen] = useState(false);
  const [resetAllDialogOpen, setResetAllDialogOpen] = useState(false);
  const [projectBulkApproveDialogOpen, setProjectBulkApproveDialogOpen] = useState(false);
  const [rejectUnpaidDialogOpen, setRejectUnpaidDialogOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { openTimesheetEntry } = useTimesheetModals();
  const { openModal } = useModalNavigation();

  // Full-page entry mode when modal=timesheet_entry
  const isEntryMode = searchParams.get("modal") === "timesheet_entry";
  const urlProjectId = searchParams.get("projectId");
  const urlProjectFilter = searchParams.get("project");
  const entryEmployeeId = searchParams.get("employeeId");

  const urlViewMode = searchParams.get("view") as "table" | "calendar" | null;
  const viewEmployeeId = searchParams.get("employee");
  const urlEmployeeId = searchParams.get("employee");
  const urlStatus = parseTimesheetStatusFilter(searchParams.get("status"));

  const handleEntryClose = useCallback(() => {
    const params = new URLSearchParams(searchParams);
    params.delete("modal");
    params.delete("projectId");
    params.delete("employeeId");
    navigate(`/timesheet${params.toString() ? `?${params}` : ""}`, {
      replace: true,
    });
  }, [navigate, searchParams]);

  // View mode state
  const [viewMode, setViewMode] = useState<"table" | "calendar">(() => {
    if (urlViewMode === "table" || urlViewMode === "calendar")
      return urlViewMode;
    return viewEmployeeId ? "calendar" : "table";
  });

  const timesheetManagement = useTimesheetManagement({
    userRole,
    useYearToDate: !isAdmin,
  });

  const approveAllMutation = useApproveAllTimesheets();
  const resetAllMutation = useResetAllTimesheets();

  // Global (unfiltered) summary for the "Duyệt hết" confirm — backend
  // approveAll() ignores filters and approves system-wide, so we show the
  // honest, unfiltered scope here.
  const { data: globalSummary, refetch: refetchGlobalSummary } =
    useTimesheetSummary({});

  const handleAddTimesheet = useCallback(() => {
    if (isAdmin) {
      openModal(MODAL_IDS.TIMESHEET_ENTRY);
    } else {
      openTimesheetEntry();
    }
  }, [isAdmin, openModal, openTimesheetEntry]);

  const handleEditTimesheet = useCallback(
    (timesheet: Timesheet) => {
      if (isAdmin) {
        openModal(MODAL_IDS.TIMESHEET_ENTRY, {
          projectId: timesheet.project_id?.toString(),
          employeeId: timesheet.employee_id?.toString(),
          entryId: timesheet.id?.toString(),
        });
      } else {
        timesheetManagement.handleEdit(timesheet);
      }
    },
    [isAdmin, openModal, timesheetManagement],
  );

  // Open the safe "Duyệt hết" flow — refresh the global summary first so the
  // confirm dialog shows accurate, unfiltered counts.
  const handleBulkApprove = useCallback(() => {
    refetchGlobalSummary();
    setBulkApproveDialogOpen(true);
  }, [refetchGlobalSummary]);

  const handleConfirmBulkApprove = async () => {
    try {
      await approveAllMutation.mutateAsync();
      setBulkApproveDialogOpen(false);
    } catch {
      /* handled by mutation */
    }
  };

  // "Bỏ duyệt hết" — reset all approved (unpaid) timesheets to pending.
  const handleResetAll = useCallback(() => {
    refetchGlobalSummary();
    setResetAllDialogOpen(true);
  }, [refetchGlobalSummary]);

  const handleConfirmResetAll = async () => {
    try {
      await resetAllMutation.mutateAsync();
      setResetAllDialogOpen(false);
    } catch {
      /* handled by mutation */
    }
  };

  const handleProjectBulkApprove = useCallback(() => {
    if (timesheetManagement.projectPendingTimesheets.length === 0) {
      toast({
        title: "Thông báo",
        description: "Không có bảng công pending nào cho dự án này.",
      });
      return;
    }
    setProjectBulkApproveDialogOpen(true);
  }, [timesheetManagement.projectPendingTimesheets]);

  const handleConfirmProjectBulkApprove = async () => {
    try {
      await timesheetManagement.handleProjectBulkApprove();
      setProjectBulkApproveDialogOpen(false);
      toast({ title: "Duyệt dự án thành công" });
    } catch {
      toast({
        title: "Lỗi",
        description: "Không thể duyệt bảng công dự án.",
        variant: "destructive",
      });
    }
  };

  const statsFilters = useMemo(() => ({
    project_id: timesheetManagement.selectedProject !== "all" ? parseInt(timesheetManagement.selectedProject) : undefined,
    fromDate: timesheetManagement.selectedMonth !== "all" ? `${timesheetManagement.selectedMonth}-01` : undefined,
    toDate: timesheetManagement.selectedMonth !== "all" ? (() => {
      const parts = timesheetManagement.selectedMonth.split("-");
      const lastDay = new Date(parseInt(parts[0]), parseInt(parts[1]), 0).getDate();
      return `${timesheetManagement.selectedMonth}-${lastDay.toString().padStart(2, "0")}`;
    })() : undefined,
  }), [timesheetManagement.selectedProject, timesheetManagement.selectedMonth]);

  const timesheetStats = useTimesheetStatsConfig(statsFilters);

  // Initialize employee/status/project selection from URL on mount only
  useEffect(() => {
    if (
      urlEmployeeId &&
      urlEmployeeId !== timesheetManagement.selectedEmployee
    ) {
      timesheetManagement.setSelectedEmployee(urlEmployeeId);
    }
    if (urlStatus && urlStatus !== timesheetManagement.statusFilter) {
      timesheetManagement.setStatusFilter(urlStatus);
    }
    if (
      urlProjectFilter &&
      urlProjectFilter !== timesheetManagement.selectedProject
    ) {
      timesheetManagement.setSelectedProject(urlProjectFilter);
    }
    // Only initialize from the incoming route; subsequent changes are owned by
    // the page filters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update URL when selection changes
  useEffect(() => {
    const newParams = new URLSearchParams(searchParams);
    const isSpecific =
      timesheetManagement.selectedEmployee &&
      timesheetManagement.selectedEmployee !== "all" &&
      timesheetManagement.selectedEmployee.trim() !== "";

    if (isSpecific) {
      newParams.set("employee", timesheetManagement.selectedEmployee);
      newParams.set("view", viewMode);
    } else {
      newParams.delete("employee");
      newParams.delete("view");
      if (viewMode !== "table") setViewMode("table");
    }

    if (newParams.toString() !== searchParams.toString()) {
      setSearchParams(newParams, { replace: true });
    }
  }, [
    timesheetManagement.selectedEmployee,
    viewMode,
    searchParams,
    setSearchParams,
  ]);

  // All hooks must be called BEFORE any early returns

  const handleDelete = useCallback(
    async (timesheet: Timesheet) => {
      await timesheetManagement.handleDelete(timesheet);
    },
    [timesheetManagement],
  );

  // Render full-page entry view AFTER all hooks are defined
  if (isEntryMode) {
    return (
      <div className="flex min-h-[100dvh] flex-col overflow-x-clip bg-card pb-[env(safe-area-inset-bottom)]">
        <MobileTimesheetEntry
          isOpen={true}
          onClose={handleEntryClose}
          projectId={urlProjectId ? Number(urlProjectId) : undefined}
          employeeId={entryEmployeeId ? Number(entryEmployeeId) : undefined}
        />
        <div id="datepicker-portal" />
      </div>
    );
  }

  if (
    timesheetManagement.isLoading &&
    timesheetManagement.timesheets.length === 0
  ) {
    return (
      <MobilePageShell className="space-y-3">
        {/* Mobile header skeleton */}
        <div className="flex justify-between gap-2">
          <div className="space-y-1 flex-1">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-3.5 w-48" />
          </div>
          <Skeleton className="h-9 w-20 shrink-0" />
          <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
        </div>
        {/* Filters skeleton */}
        <div className="flex gap-2">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-9 flex-1" />
          <Skeleton className="h-9 flex-1" />
        </div>
        {/* List skeleton */}
        <Skeleton className="h-80" />
      </MobilePageShell>
    );
  }

  // PAYSUB-61: the two stat cards collapse into one horizontal strip — same
  // figures, same filter taps, one row of small type.
  // PAYSUB-93: per-status cells are 1-tap filter chips with an active state,
  // and the strip lists every status bucket so Đã duyệt + Chờ duyệt + Bị loại
  // always equals Tổng công (the backend total is exactly that sum).
  const summary = timesheetStats.summary;
  const statusFilter = timesheetManagement.statusFilter;
  const toggleStatusFilter = (status: TimesheetStatusFilter) =>
    timesheetManagement.setStatusFilter(statusFilter === status ? "all" : status);
  const showPendingStats =
    !!summary && (summary.pendingApproval > 0 || (summary.pendingEmployees ?? 0) > 0);
  const statCells: StatCell[] =
    !isAdmin && summary
      ? [
          { label: "Nhân viên", value: summary.totalEmployees ?? 0 },
          { label: "Tổng công", value: summary.totalEntries },
          {
            label: "Đã duyệt",
            value: summary.approvedEntries,
            accent: statusFilter === "approved",
            isPressed: statusFilter === "approved",
            onClick:
              summary.approvedEntries > 0
                ? () => toggleStatusFilter("approved")
                : undefined,
          },
          ...(showPendingStats
            ? [
                {
                  label: "Chờ duyệt",
                  value: summary.pendingApproval,
                  tone: "amber" as const,
                  isPressed: statusFilter === "pending_approval",
                  onClick: () => toggleStatusFilter("pending_approval"),
                },
                {
                  label: "Chờ thanh toán",
                  value: summary.pendingEmployees ?? 0,
                  tone: "amber" as const,
                  isPressed: statusFilter === "pending_payment",
                  onClick: () => toggleStatusFilter("pending_payment"),
                },
              ]
            : []),
          ...(summary.rejectedEntries > 0
            ? [
                {
                  label: "Bị loại",
                  value: summary.rejectedEntries,
                  isPressed: statusFilter === "rejected",
                  onClick: () => toggleStatusFilter("rejected"),
                },
              ]
            : []),
        ]
      : [];

  return (
    <MobilePageShell className="space-y-2 bg-muted/40">
      <TimesheetPageHeaderMobile
        onAddTimesheet={handleAddTimesheet}
        onBccUpload={() => setBccUploadOpen(true)}
        onBccHistory={() => setBccHistoryOpen(true)}
        onChuyenLo={() => setChuyenLoOpen(true)}
        onNhapKQ={canUploadTransferResult(user?.role) ? () => setNhapKQOpen(true) : undefined}
        onBulkApprove={isAdmin ? handleBulkApprove : undefined}
        onResetAll={isAdmin ? handleResetAll : undefined}
        onRejectUnpaid={isAdmin ? () => setRejectUnpaidDialogOpen(true) : undefined}
        userRole={userRole}
        monthValue={timesheetManagement.selectedMonth}
        onMonthChange={timesheetManagement.setSelectedMonth}
      />

      {/* Summary stats — one dense strip (PAYSUB-61); partner-role view
          (admin uses its own dialogs instead). Cells keep their filter taps. */}
      {!isAdmin && statCells.length > 0 && <StatsStrip cells={statCells} />}

      {/* PAYSUB-92: no outer surface — search/filters/list sit directly on
          the tinted canvas; cards carry their own hairline. */}
      <TimesheetDisplaySection
        timesheetManagement={timesheetManagement}
        onEdit={handleEditTimesheet}
        onDelete={handleDelete}
        onAddTimesheet={handleAddTimesheet}
        onApprove={isAdmin ? timesheetManagement.handleApprove : undefined}
        onBulkApprove={isAdmin ? handleBulkApprove : undefined}
        userRole={userRole}
      />

      {/* Admin-only global dialogs */}
      {isAdmin && (
        <>
          <ConfirmDialog
            open={bulkApproveDialogOpen}
            onOpenChange={setBulkApproveDialogOpen}
            title="Duyệt hết bảng công"
            description={
              <div className="space-y-0 divide-y divide-border/60">
                <div className="flex flex-col gap-1 py-2 text-sm min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
                  <span className="text-muted-foreground">Bảng công chờ duyệt</span>
                  <span className="font-semibold tabular-nums min-[380px]:text-right">
                    {globalSummary?.pendingApproval ?? 0}
                  </span>
                </div>
                <div className="flex flex-col gap-1 py-2 text-sm min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
                  <span className="text-muted-foreground">Số NV liên quan</span>
                  <span className="font-semibold tabular-nums min-[380px]:text-right">
                    {globalSummary?.pendingEmployees ?? "—"}
                  </span>
                </div>
              </div>
            }
            confirmText="Duyệt hết"
            onConfirm={handleConfirmBulkApprove}
            loading={approveAllMutation.isPending}
            disabled={(globalSummary?.pendingApproval ?? 0) === 0}
          />
          <ConfirmDialog
            open={resetAllDialogOpen}
            onOpenChange={setResetAllDialogOpen}
            title="Bỏ duyệt tất cả bảng công"
            description={
              <div className="space-y-0 divide-y divide-border/60">
                <div className="flex flex-col gap-1 py-2 text-sm min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
                  <span className="text-muted-foreground">Bảng công đã duyệt</span>
                  <span className="font-semibold tabular-nums min-[380px]:text-right">
                    {globalSummary?.approvedEntries ?? 0}
                  </span>
                </div>
                <div className="flex flex-col gap-1 py-2 text-sm min-[380px]:flex-row min-[380px]:items-center min-[380px]:justify-between">
                  <span className="text-muted-foreground">Bảng công đã thanh toán</span>
                  <span className="font-semibold tabular-nums min-[380px]:text-right">
                    {globalSummary?.paidEntries ?? 0}
                  </span>
                </div>
                <p className="py-2 text-xs text-muted-foreground">
                  Toàn bộ bảng công đã duyệt (chưa thanh toán) sẽ trở về trạng thái chờ duyệt. Bảng công đã thanh toán không bị ảnh hưởng.
                </p>
              </div>
            }
            confirmText="Bỏ duyệt"
            confirmVariant="destructive"
            onConfirm={handleConfirmResetAll}
            loading={resetAllMutation.isPending}
            disabled={(globalSummary?.approvedEntries ?? 0) === 0}
          />
          <ConfirmDialog
            open={projectBulkApproveDialogOpen}
            onOpenChange={setProjectBulkApproveDialogOpen}
            title="Duyệt bảng công theo dự án"
            description={createProjectBulkApprovalContent(
              timesheetManagement.selectedProjectDetails?.name || "Dự án đã chọn",
              timesheetManagement.projectPendingTimesheets,
            )}
            confirmText="Duyệt dự án"
            onConfirm={handleConfirmProjectBulkApprove}
            loading={timesheetManagement.isLoading}
          />
          <RejectUnpaidTimesheetsDialog
            open={rejectUnpaidDialogOpen}
            onOpenChange={setRejectUnpaidDialogOpen}
            initialProjectId={
              timesheetManagement.selectedProject !== "all"
                ? Number(timesheetManagement.selectedProject)
                : undefined
            }
          />
        </>
      )}

      <BCCUploadModal
        open={bccUploadOpen}
        onClose={() => setBccUploadOpen(false)}
        projectId={
          timesheetManagement.selectedProject !== "all"
            ? parseInt(timesheetManagement.selectedProject, 10)
            : 0
        }
        projects={timesheetManagement.projects}
      />

      <UploadHistorySheet
        open={bccHistoryOpen}
        onClose={() => setBccHistoryOpen(false)}
        projects={timesheetManagement.projects}
      />

      <ChuyenLoDialog open={chuyenLoOpen} onOpenChange={setChuyenLoOpen} />
      <NhapKQDialog open={nhapKQOpen} onOpenChange={setNhapKQOpen} />
    </MobilePageShell>
  );
}
