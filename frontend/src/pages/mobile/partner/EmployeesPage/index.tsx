import { useState, useCallback, useMemo } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { MobileFilterTrigger, MobileSearchSheet } from "@/components/shared/MobileSearchSheet";
import { MobilePageHeader } from "@/components/shared/MobilePageHeader";
import { MobilePageShell, MobileSurface } from "@/components/shared/MobilePageShell";
import { MobilePagination } from "@/components/shared/MobilePagination";
import { getConsoleKicker } from "@/lib/console";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Skeleton } from "@/components/ui/skeleton";
import { EmployeeMobileCard } from "@/components/employees/EmployeeMobileCard";
import { EmployeeEmptyStates } from "@/components/employees/EmployeeEmptyStates";
import { usePartnerEmployeesData } from "@/hooks/partner-employees/usePartnerEmployeesData";
import { useClaimProjectEmployees, useReleaseProjectEmployees, useRequestEmployeeAccess, useRevokeEmployeeAccess } from "@/hooks/api/useEmployees";
import { getEmployeeProjects } from "@/types/api/employee.types";
import { useAuth } from "@/contexts";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useEmployeeModals, useModalNavigation } from "@/hooks/useModalNavigation";
import { MODAL_IDS } from "@/constants/modalRegistry";
import { MissingMobileSection } from "@/components/employees/MissingMobileSection";
import { useAssignableProjects } from "@/hooks/api/useProjects";
import { useProjectClaimPool } from "@/hooks/api/useProjectClaimPool";
import { useEmployeeExport } from "@/hooks/employees/useEmployeeExport";
import { ExportEmployeesModal } from "@/components/modals/ExportEmployeesModal";
import { canClaimEmployee, canPartnerManageProject } from "@/lib/permissions";
import { FileSpreadsheet, Users } from "lucide-react";
import { Download01, Plus, UserMinus01, UserPlus01, XClose } from "@untitledui/icons";
import type { Employee } from "@/types/api/employee.types";

// Generate last 12 months
const getMonthOptions = () => {
  const options: { value: string; label: string }[] = [];
  const now = new Date();
  for (let i = 0; i < 12; i++) {
    const date = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    const label = `T${date.getMonth() + 1}/${date.getFullYear()}`;
    options.push({ value, label });
  }
  return options;
};

const monthOptions = getMonthOptions();

const EmployeesPageMobile = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const {
    employees,
    isLoading,
    searchEmployees,
    clearSearch,
    searchTerm,
    projectId,
    filterByProject,
    statusFilter,
    month,
    updateStatusFilter,
    updateMonth,
    clearAllFilters,
    sortBy,
    sortOrder,
    handleSortChange,
    pagination,
    handlePageChange,
  } = usePartnerEmployeesData();

  const { data: projectsData } = useAssignableProjects();
  // PAYSUB-134: the "+ Thêm dự án" picker draws from the claim pool (the
  // whole project list the claim API accepts), not the scoped project list —
  // a quanly adds any project team into their own view.
  const { data: claimPoolData } = useProjectClaimPool();
  const { exportEmployees, isExporting } = useEmployeeExport();
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const { openEmployeeDetails, openAddEmployee } = useEmployeeModals();
  const { openModal } = useModalNavigation();
  const requestAccess = useRequestEmployeeAccess();
  const revokeAccess = useRevokeEmployeeAccess();
  // PAYSUB-90: compose "Nhân viên của tôi" per project — claim a whole
  // project's team or release it, instantly, no approval step.
  const claimProject = useClaimProjectEmployees();
  const releaseProject = useReleaseProjectEmployees();
  const [releaseProjectTarget, setReleaseProjectTarget] = useState<{ id: number; name: string } | null>(null);
  const [projectPickerOpen, setProjectPickerOpen] = useState(false);
  // Chips = distinct projects among the claimed employees.
  const claimedProjects = useMemo(() => {
    const byId = new Map<number, string>();
    for (const employee of employees ?? []) {
      for (const project of getEmployeeProjects(employee)) {
        if (!byId.has(project.project_id)) byId.set(project.project_id, project.name);
      }
    }
    return Array.from(byId, ([id, name]) => ({ id, name }));
  }, [employees]);
  const { user } = useAuth();
  const [removeTarget, setRemoveTarget] = useState<Employee | null>(null);
  const canClaim = canClaimEmployee();
  const canCreateEmployee = canPartnerManageProject();
  const handleClaim = useCallback(
    (employee: Employee) => {
      requestAccess.mutate(employee.id, {
        // Same flow as desktop: open the detail sheet only after the server
        // has persisted the manage permission.
        onSuccess: () => openEmployeeDetails(employee.id.toString()),
      });
    },
    [openEmployeeDetails, requestAccess],
  );

  const handleEmployeeClick = useCallback(
    (employee: Employee) => {
      openEmployeeDetails(employee.id.toString());
    },
    [openEmployeeDetails],
  );

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (statusFilter) count++;
    if (month) count++;
    if (projectId) count++;
    return count;
  }, [statusFilter, month, projectId]);

  const projects = useMemo(
    () =>
      projectsData?.data?.map((p) => ({
        id: p.id,
        name: p.name,
        code: p.code,
      })) ?? [],
    [projectsData],
  );
  // PAYSUB-90: pool projects whose team is not (fully) in view yet. The pool
  // is the claim-pool list (scope=global): the picker must offer the same
  // projects the claim API accepts, and a project with rows already visible
  // via shares is still addable — claiming composes its team into the view.
  const claimableProjects = useMemo(
    () =>
      (claimPoolData?.data ?? [])
        .filter((p) => !claimedProjects.some((c) => c.id === p.id))
        .map((p) => ({ id: p.id, name: p.name, code: p.code })),
    [claimPoolData, claimedProjects],
  );

  if (isLoading) {
    return (
      <div className="flex flex-col h-full">
        {/* Header skeleton */}
        <div className="px-4 pt-4 pb-3 flex items-center justify-between">
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-9 w-16" />
        </div>
        {/* Search sheet trigger skeleton */}
        <div className="px-4 pb-3">
          <Skeleton className="h-9 w-full rounded-lg" />
        </div>
        {/* Cards skeleton */}
        <div className="px-4 space-y-3">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-28 w-full rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <MobilePageShell className="space-y-3">
      {/* ── Header ── */}
      <MobilePageHeader
        title="Nhân viên"
        kicker={getConsoleKicker(pathname)}
        icon={Users}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-11 w-11 p-0 shrink-0 rounded-xl border-border bg-card"
              aria-label="Xuất danh sách nhân viên"
              onClick={() => setExportModalOpen(true)}
              disabled={isExporting}
            >
              <Download01 className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">{isExporting ? "Đang xuất" : "Xuất"}</span>
            </Button>
            {/* Same write scope as the import API (admin + quanly);
                ketoan/giamdoc get no dead button. */}
            {canCreateEmployee && (
              <Button
                variant="outline"
                size="sm"
                className="h-11 w-11 p-0 shrink-0 rounded-xl border-border bg-card"
                aria-label="Nhập danh sách nhân viên từ Excel"
                onClick={() => openModal(MODAL_IDS.EMPLOYEE_IMPORT)}
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">Nhập Excel</span>
              </Button>
            )}
            {canCreateEmployee && (
              <Button
                size="sm"
                className="h-11 px-3 shrink-0 rounded-xl"
                onClick={() => openAddEmployee()}
              >
                <Plus className="h-4 w-4 mr-1" aria-hidden="true" />
                Thêm
              </Button>
            )}
          </div>
        }
      />

      {/* Missing/duplicate phone warning — renders nothing while loading or
          when both lists are clean. */}
      <MissingMobileSection onEmployeeClick={handleEmployeeClick} />

      {/* ── Search + Filter (PAYSUB-131: bottom-sheet Search + "Lọc (N)") ── */}
      <MobileSurface className="flex gap-2 p-3">
        <MobileSearchSheet
          value={searchTerm}
          onSearch={searchEmployees}
          placeholder="Tìm kiếm nhân viên..."
        />
        <MobileFilterTrigger
          activeCount={activeFilterCount}
          onClick={() => setFilterSheetOpen(true)}
        />
      </MobileSurface>

      {/* ── PAYSUB-90: "Dự án của tôi" strip — claim a whole project's team
             into the view or release it, instantly, no approval. ── */}
      {canClaim && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {claimedProjects.map((project) => (
              <span
                key={project.id}
                className="inline-flex max-w-full items-center gap-1 rounded-full border border-border bg-secondary py-1 pl-3 pr-1 text-xs font-medium text-secondary-foreground"
              >
                <span className="truncate">{project.name}</span>
                <button
                  type="button"
                  onClick={() => setReleaseProjectTarget(project)}
                  disabled={releaseProject.isPending}
                  className="inline-flex h-9 min-h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors active:bg-muted disabled:opacity-50"
                  aria-label={`Gỡ dự án ${project.name} khỏi danh sách`}
                >
                  <XClose aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => setProjectPickerOpen((open) => !open)}
              disabled={claimableProjects.length === 0}
              aria-expanded={projectPickerOpen}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-dashed border-border bg-card px-3 text-xs font-semibold text-foreground disabled:opacity-50"
            >
              <Plus aria-hidden="true" className="h-3.5 w-3.5" />
              Thêm dự án
            </button>
          </div>
          {projectPickerOpen && claimableProjects.length > 0 && (
            <SearchableSelect
              value="all"
              onChange={(v) => {
                const id = parseInt(v);
                if (!Number.isNaN(id)) claimProject.mutate(id);
                setProjectPickerOpen(false);
              }}
              searchPlaceholder="Tìm dự án..."
              placeholder="Chọn dự án để thêm vào danh sách"
              options={claimableProjects.map((p) => ({
                value: p.id.toString(),
                label: p.name,
              }))}
            />
          )}
        </div>
      )}

      {/* ── Active filter chips — real buttons so they are keyboard reachable;
             dense targets per the 29/11 owner ruling (no 44px minimum). ── */}
      {activeFilterCount > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {statusFilter && (
            <button
              type="button"
              onClick={() => updateStatusFilter(undefined)}
              aria-label={`Bỏ lọc trạng thái: ${statusFilter === "working" ? "Đang làm việc" : "Chưa phân công"}`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 text-xs font-medium text-secondary-foreground"
            >
              {statusFilter === "working" ? "Đang làm việc" : "Chưa phân công"}
              <XClose aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          )}
          {month && (
            <button
              type="button"
              onClick={() => updateMonth(undefined)}
              aria-label={`Bỏ lọc tháng: ${monthOptions.find((m) => m.value === month)?.label ?? month}`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 text-xs font-medium text-secondary-foreground"
            >
              {monthOptions.find((m) => m.value === month)?.label ?? month}
              <XClose aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          )}
          {projectId && (
            <button
              type="button"
              onClick={() => filterByProject(null)}
              aria-label={`Bỏ lọc dự án: ${projects.find((p) => p.id === projectId)?.name ?? "Dự án"}`}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-xl border border-border bg-secondary px-3 text-xs font-medium text-secondary-foreground"
            >
              {projects.find((p) => p.id === projectId)?.name ?? "Dự án"}
              <XClose aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            onClick={clearAllFilters}
            className="min-h-8 px-1 text-xs text-muted-foreground underline underline-offset-2"
          >
            Xóa tất cả
          </button>
        </div>
      )}

      {/* ── Employee list ── */}
      <div className="flex-1 space-y-3">
        {employees.length === 0 ? (
          <EmployeeEmptyStates
            searchTerm={searchTerm}
            onClearSearch={() => searchEmployees("")}
            onAddEmployee={canCreateEmployee ? () => openAddEmployee() : undefined}
          />
        ) : (
          <>
            <div className="space-y-2">
              {employees.map((employee) => (
                <EmployeeMobileCard
                  key={employee.id}
                  employee={employee}
                  onClick={handleEmployeeClick}
                  onPendingTimesheets={(selectedEmployee) =>
                    navigate(`/timesheet?employee=${selectedEmployee.id}`)
                  }
                  action={
                    canClaim && employee.is_accessible === false ? (
                      <Button
                        type="button"
                        variant="outline"
                        className="h-8 w-full gap-1.5 border-primary/40 text-primary hover:bg-primary/10"
                        disabled={requestAccess.isPending}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleClaim(employee);
                        }}
                      >
                        <UserPlus01 className="h-4 w-4" aria-hidden="true" />
                        Yêu cầu quản lý
                      </Button>
                    ) : canClaim ? (
                      // Scoped view: "Xóa khỏi danh sách của tôi" on every row
                      // (PAYSUB-134) — the action drops the partner's claim and
                      // excludes the row from their own view, so created and
                      // project-visible rows leave too.
                      <Button
                        type="button"
                        variant="outline"
                        className="h-8 w-full gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10"
                        disabled={revokeAccess.isPending}
                        onClick={(e) => {
                          e.stopPropagation();
                          setRemoveTarget(employee);
                        }}
                      >
                        <UserMinus01 className="h-4 w-4" aria-hidden="true" />
                        Xóa khỏi danh sách của tôi
                      </Button>
                    ) : undefined
                  }
                />
              ))}
            </div>
            <MobilePagination
              pagination={pagination}
              onPageChange={handlePageChange}
            />
          </>
        )}
      </div>

      {/* ── Filter sheet ── */}
      <Sheet open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[90dvh] overflow-y-auto rounded-t-2xl border-border px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-2"
        >
          <div className="mx-auto mt-2 mb-1 h-1 w-10 rounded-full bg-muted-foreground/30" />
          <SheetHeader className="pb-3">
            <SheetTitle className="text-base font-semibold text-center">Bộ lọc</SheetTitle>
          </SheetHeader>

          <div className="space-y-4">
            {/* Status */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-[0.03em] text-muted-foreground">
                Trạng thái
              </label>
              <Select
                value={statusFilter ?? "all"}
                onValueChange={(v) =>
                  updateStatusFilter(
                    v === "all" ? undefined : (v as "working" | "unassigned"),
                  )
                }
              >
                <SelectTrigger className="h-9 rounded-lg">
                  <SelectValue placeholder="Tất cả trạng thái" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả trạng thái</SelectItem>
                  <SelectItem value="working">Đang làm việc</SelectItem>
                  <SelectItem value="unassigned">Chưa phân công</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Month */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-[0.03em] text-muted-foreground">
                Tháng
              </label>
              <Select
                value={month ?? "all"}
                onValueChange={(v) =>
                  updateMonth(v === "all" ? undefined : v)
                }
              >
                <SelectTrigger className="h-9 rounded-lg">
                  <SelectValue placeholder="Tất cả tháng" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả tháng</SelectItem>
                  {monthOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Project */}
            {projects.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold uppercase tracking-[0.03em] text-muted-foreground">
                  Dự án
                </label>
                <SearchableSelect
                  value={projectId ? projectId.toString() : "all"}
                  onChange={(v) =>
                    filterByProject(v === "all" ? null : parseInt(v))
                  }
                  searchPlaceholder="Tìm dự án..."
                  options={[
                    { value: "all", label: "Tất cả dự án" },
                    ...projects.map((p) => ({
                      value: p.id.toString(),
                      label: p.name,
                    })),
                  ]}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-[0.03em] text-muted-foreground">
                Sắp xếp
              </label>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <Select
                  value={sortBy}
                  onValueChange={(value) => handleSortChange(value, sortOrder)}
                >
                  <SelectTrigger className="h-9 min-w-0 rounded-lg">
                    <SelectValue placeholder="Sắp xếp theo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fullname">Tên nhân viên</SelectItem>
                    <SelectItem value="created_at">Ngày tạo</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 min-w-20 rounded-lg"
                  onClick={() =>
                    handleSortChange(
                      sortBy,
                      sortOrder === "asc" ? "desc" : "asc",
                    )
                  }
                >
                  {sortOrder === "asc" ? "Tăng" : "Giảm"}
                </Button>
              </div>
            </div>

            {/* Actions */}
            <div className="grid grid-cols-1 gap-3 pt-4 min-[380px]:grid-cols-2">
              <Button
                variant="outline"
                className="flex-1 h-9 rounded-lg"
                onClick={() => {
                  clearAllFilters();
                  setFilterSheetOpen(false);
                }}
              >
                Xóa bộ lọc
              </Button>
              <Button
                className="flex-1 h-9 rounded-lg"
                onClick={() => setFilterSheetOpen(false)}
              >
                Áp dụng
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <ConfirmDialog
        open={releaseProjectTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReleaseProjectTarget(null);
        }}
        title="Gỡ dự án khỏi danh sách?"
        description={
          releaseProjectTarget
            ? `Toàn bộ nhân viên của dự án "${releaseProjectTarget.name}" sẽ rời khỏi "Nhân viên của tôi". Bạn có thể thêm lại từ "+ Thêm dự án" bất kỳ lúc nào.`
            : ""
        }
        confirmText="Gỡ dự án"
        cancelText="Giữ lại"
        confirmVariant="destructive"
        loading={releaseProject.isPending}
        onConfirm={() => {
          if (!releaseProjectTarget) return Promise.resolve();
          const target = releaseProjectTarget;
          const { promise, resolve } = Promise.withResolvers<void>();
          releaseProject.mutate(target.id, { onSettled: () => resolve() });
          return promise;
        }}
      />

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title="Xóa khỏi danh sách của tôi?"
        description={
          removeTarget
            ? `Nhân viên ${removeTarget.fullname} sẽ rời khỏi "Nhân viên của tôi". Bạn có thể yêu cầu quản lý lại từ "Tất cả NV" bất kỳ lúc nào.`
            : ""
        }
        confirmText="Xóa khỏi danh sách"
        cancelText="Giữ lại"
        confirmVariant="destructive"
        loading={revokeAccess.isPending}
        onConfirm={() => {
          if (!removeTarget || !user?.id) return Promise.resolve();
          const target = removeTarget;
          // Project TS lib predates Promise.withResolvers — executor form required.
          return new Promise<void>((resolve) => {
            revokeAccess.mutate(
              { employeeId: target.id, userId: Number(user.id) },
              { onSettled: () => resolve() },
            );
          });
        }}
      />

      <ExportEmployeesModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        onExport={(projectIds) => exportEmployees(projectIds)}
        projects={projects}
        isExporting={isExporting}
      />
    </MobilePageShell>
  );
};

export default EmployeesPageMobile;
