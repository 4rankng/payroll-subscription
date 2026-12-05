import { useState, useMemo, useCallback } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { EmptyState } from "@/components/shared/EmptyState";
import { usePartnerEmployeesData } from "@/hooks/partner-employees/usePartnerEmployeesData";
import { useEmployeeModals, useModalNavigation } from "@/hooks/useModalNavigation";
import { MODAL_IDS } from "@/constants/modalRegistry";
import { MissingMobileSection } from "@/components/employees/MissingMobileSection";
import { useEmployeeExport } from "@/hooks/employees/useEmployeeExport";
import { useAssignableProjects } from "@/hooks/api/useProjects";
import { useTableSorting } from "@/utils/sorting";
import { Skeleton } from "@/components/ui/skeleton";
import { XClose } from "@untitledui/icons";
import type { Employee } from "@/types/api/employee.types";
import { useMediaQuery } from "@/hooks/useBreakpoint";
import { canClaimEmployee, canPartnerManageProject } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { createEmployeeColumns } from "@/config/employee-table-desktop";
import {
  EmployeesPageHeader,
  EmployeesFilterBar,
  EmployeePoolBanner,
} from "./EmployeesPageChrome";
import { ClaimedProjectsBar, EmployeesPageDialogs } from "./EmployeesPageDialogs";

const EmployeesPage = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [poolView, setPoolView] = useState<"mine" | "global">("mine");

  // PAYSUB-144: the "Nhân viên của tôi / Tất cả NV" toggle renders only for
  // claim-capable roles (quanly). ketoan/giamdoc have no claim workflow and the
  // backend never claim-scopes their list, so both tabs would show the same
  // full list — they get the default unscoped pool with no toggle and the
  // claim affordances hidden (canClaimEmployee gates those too), never a blank
  // region: an empty result falls through to the structured empty state below.
  const {
    employees,
    pagination,
    isLoading,
    error: listError,
    refetch,
    searchEmployees,
    searchTerm,
    projectId,
    filterByProject,
    statusFilter,
    month,
    updateStatusFilter,
    updateMonth,
    clearAllFilters,
    handlePageChange,
    handlePageSizeChange,
    sortBy,
    sortOrder,
    handleSortChange,
    claimPending,
    releasePending,
    removePending,
    claimedProjects,
    claimableProjects,
    handleClaim,
    handleClaimProject,
    handleReleaseProject,
    handleRemoveEmployee,
    releaseProjectTarget,
    setReleaseProjectTarget,
    removeTarget,
    setRemoveTarget,
  } = usePartnerEmployeesData(poolView === "global" ? "global" : undefined);

  const canClaim = canClaimEmployee();
  const canCreateEmployee = canPartnerManageProject();

  const { openEmployeeDetails, openAddEmployee } = useEmployeeModals();
  const { openModal } = useModalNavigation();

  const { sorting, onSortingChange } = useTableSorting(
    sortBy,
    sortOrder,
    handleSortChange,
  );

  const { data: projectsData } = useAssignableProjects();
  const { exportEmployees, isExporting } = useEmployeeExport();
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const handleEmployeeClick = useCallback(
    (employee: Employee) => {
      if (canClaim && poolView === "global" && employee.is_accessible === false) {
        handleClaim(employee);
        return;
      }
      openEmployeeDetails(employee.id.toString());
    },
    [canClaim, handleClaim, openEmployeeDetails, poolView],
  );

  const handleOpenTimesheet = useCallback(
    (employee: Employee) => {
      navigate(`/timesheet?employee=${employee.id}`);
    },
    [navigate],
  );

  const projects = useMemo(
    () =>
      projectsData?.data?.map((p) => ({
        id: p.id,
        name: p.name,
        code: p.code,
      })) ?? [],
    [projectsData],
  );
  const columns = useMemo(
    () => createEmployeeColumns({
      role: "partner",
      poolView,
      canClaim,
      claimPending,
      onClaim: handleClaim,
      onRowClick: handleEmployeeClick,
      onOpenTimesheet: handleOpenTimesheet,
      onRemove: setRemoveTarget,
    }),
    [poolView, canClaim, claimPending, handleClaim, handleEmployeeClick, handleOpenTimesheet, setRemoveTarget],
  );

  // Console table contract: Ngày tạo is the lowest-value column — hide it at
  // narrow desktop widths instead of a horizontal rail (the detail sheet and
  // export keep the field). Whole-page mobile routing happens in App.tsx
  // (ResponsivePage → pages/mobile/partner/EmployeesPage).
  const isBelowLg = useMediaQuery("(max-width: 1023.98px)");
  const desktopColumns = useMemo(
    () => columns.filter((column) => !(isBelowLg && column.id === "created_at")),
    [columns, isBelowLg],
  );

  const hasFilters = !!(statusFilter || month || projectId || searchTerm);

  // Only show full-page skeleton on initial load (no data yet).
  // During search/refetch, keep the SearchBar & filters visible so the user
  // doesn't see their input vanish.
  const isInitialLoad = isLoading && employees.length === 0 && !searchTerm;

  if (isInitialLoad) {
    return (
      <div className="p-4 lg:p-6 max-w-[1280px] mx-auto space-y-5">
        <div className="space-y-2">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-4 w-64" />
        </div>
        <Skeleton className="h-11 w-full max-w-md rounded-lg" />
        <div className="console-panel">
          <div className="console-panel-header">
            <Skeleton className="h-3 w-32" />
          </div>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 border-b border-border/55 px-4 py-3 last:border-b-0">
              <div className="h-8 w-8 rounded-full bg-muted animate-pulse" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-36" />
                <Skeleton className="h-2.5 w-28" />
              </div>
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3.5 w-20" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-full px-4 py-5 lg:px-8 lg:py-7">
      <div className="mx-auto max-w-[1480px] space-y-4">

        <div className="motion-safe:animate-fade-in-up [animation-delay:50ms] [animation-fill-mode:both]">
          <EmployeesPageHeader
            pathname={pathname}
            totalRecords={pagination?.totalRecords ?? employees.length}
            employeeCount={employees.length}
            isExporting={isExporting}
            onExport={() => setExportModalOpen(true)}
            canCreateEmployee={canCreateEmployee}
            onImport={() => openModal(MODAL_IDS.EMPLOYEE_IMPORT)}
            onAdd={() => openAddEmployee()}
          />
        </div>

        {/* Missing/duplicate phone warning — renders nothing while loading or
            when both lists are clean. */}
        <MissingMobileSection onEmployeeClick={handleEmployeeClick} />

        <div className="motion-safe:animate-fade-in-up [animation-delay:150ms] [animation-fill-mode:both]">
          <EmployeesFilterBar
            poolView={poolView}
            onPoolViewChange={setPoolView}
            canClaim={canClaim}
            searchTerm={searchTerm}
            onSearchChange={searchEmployees}
            projects={projects}
            projectId={projectId}
            onProjectChange={filterByProject}
            statusFilter={statusFilter}
            onStatusChange={updateStatusFilter}
            month={month}
            onMonthChange={updateMonth}
            hasFilters={hasFilters}
            onClearFilters={clearAllFilters}
          />
        </div>

        {poolView === "mine" && canClaim && (
          <ClaimedProjectsBar
            claimedProjects={claimedProjects}
            claimableProjects={claimableProjects}
            releasePending={releasePending}
            onRelease={setReleaseProjectTarget}
            onClaimProject={handleClaimProject}
          />
        )}

        <EmployeePoolBanner poolView={poolView} canClaim={canClaim} />

        <div className={cn(
          "console-panel motion-safe:animate-fade-in-up [animation-delay:200ms] [animation-fill-mode:both]",
          // Dense console table contract for this panel only: 34px sticky
          // header row with capped tracking, 12px body cells. Scoped overrides
          // so the shared table chrome keeps its defaults for other routes.
          "[&_.console-table_thead_tr]:h-[34px]",
          "[&_.console-table_thead_th]:h-[34px]",
          "[&_.console-table_thead_th]:py-[3px]",
          "[&_.console-table_thead_th]:leading-[1.35]",
          "[&_.console-table_thead_th]:tracking-[0.03em]",
          "[&_.console-table_td]:text-[12px]",
          // Zero rows → nothing to scroll: suppress the phantom horizontal
          // scrollbar the sized columns would otherwise force.
          employees.length === 0 && "[&_[data-slot=data-table-desktop]]:overflow-x-hidden",
        )}>
          <div className="console-panel-header justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="font-financial text-[11px] font-semibold uppercase leading-[1.35] tracking-[0.03em] text-muted-foreground">{poolView === "global" ? "Toàn bộ nhân viên" : "Danh sách nhân sự"}</span>
              <span className="hidden truncate text-xs text-muted-foreground min-[420px]:block">
                {poolView === "global"
                  ? "Danh sách mọi nhân viên trong hệ thống"
                  : "Chọn một nhân viên để xem hồ sơ chi tiết"}
              </span>
            </div>
            <span className="shrink-0 font-financial text-xs tabular-nums text-muted-foreground">{(pagination?.totalRecords ?? employees.length).toLocaleString("vi-VN")} người</span>
          </div>
          {listError && employees.length === 0 ? (
            <EmptyState
              title="Không thể tải danh sách nhân viên"
              description="Đã xảy ra lỗi khi tải dữ liệu. Vui lòng thử lại."
              size="sm"
              action={{ label: "Thử lại", onClick: () => refetch() }}
            >
              {hasFilters && (
                <button
                  onClick={clearAllFilters}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold text-muted-foreground outline-brand transition-colors hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
                >
                  <XClose className="h-3 w-3" aria-hidden="true" />
                  Xóa lọc
                </button>
              )}
            </EmptyState>
          ) : (
            <ResponsiveTable
              data={employees}
              columns={desktopColumns}
              // Mobile card view unreachable: App.tsx ResponsivePage routes
              // <768px to pages/mobile/partner/EmployeesPage, and this table's
              // own md breakpoint flips to desktop at exactly 768px.
              mobileFields={[]}
              getRowId={(row) => row.id.toString()}
              onRowClick={handleEmployeeClick}
              pagination={pagination}
              onPageChange={handlePageChange}
              onPageSizeChange={handlePageSizeChange}
              sorting={sorting}
              onSortingChange={onSortingChange}
              variant="console"
              embedded
              emptyState={
                <EmptyState
                  title={hasFilters ? "Không có nhân viên phù hợp" : poolView === "global" ? "Hệ thống chưa có nhân viên nào" : "Không có nhân viên nào"}
                  description={
                    hasFilters
                      ? "Không có kết quả phù hợp với bộ lọc của bạn."
                      : poolView === "global"
                        ? "Chưa có nhân viên nào trong hệ thống."
                        : "Chưa có nhân viên nào trong các dự án được phân quyền."
                  }
                  size="sm"
                  action={
                    hasFilters
                      ? { label: "Đặt lại bộ lọc", onClick: () => clearAllFilters() }
                      : undefined
                  }
                />
              }
              accordionType="single"
            />
          )}
        </div>

      </div>

      <EmployeesPageDialogs
        exportModalOpen={exportModalOpen}
        setExportModalOpen={setExportModalOpen}
        projects={projects}
        onExport={(projectIds) => exportEmployees(projectIds)}
        isExporting={isExporting}
        releaseProjectTarget={releaseProjectTarget}
        setReleaseProjectTarget={setReleaseProjectTarget}
        releasePending={releasePending}
        onConfirmRelease={(target) => handleReleaseProject(target.id)}
        removeTarget={removeTarget}
        setRemoveTarget={setRemoveTarget}
        removePending={removePending}
        onConfirmRemove={handleRemoveEmployee}
      />
    </div>
  );
};

export default EmployeesPage;
