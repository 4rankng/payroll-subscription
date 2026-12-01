import { useState, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { MobileFilterTrigger, MobileSearchSheet } from "@/components/shared/MobileSearchSheet";
import { MobilePageHeader } from "@/components/shared/MobilePageHeader";
import { MobileStatStrip } from "@/components/shared/MobileStatStrip";
import { MobilePageShell, MobileSurface } from "@/components/shared/MobilePageShell";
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
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ProjectMobileList } from "@/components/projects/ProjectMobileList";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/ui/error-state";
import { useProjects } from "@/hooks/api/useProjects";
import { useClaimProjectEmployees, useReleaseProjectEmployees } from "@/hooks/api/useEmployees";
import { useProjectFilters } from "@/hooks/projects/useProjectFilters";
import { useProjectModals } from "@/hooks/useModalNavigation";
import { usePartnerProjectSummary } from "@/hooks/partner/usePartnerProjectSummary";
import { generateMonthOptions } from "@/utils/dateHelpers";
import { authManager } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { Briefcase } from "lucide-react";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  XClose,
} from "@untitledui/icons";
import type { Project } from "@/types/api/project.types";
import { canPartnerManageProject } from "@/lib/permissions";

const ITEMS_PER_PAGE = 20;

// PAYSUB-155: quanly-only list scope — "Dự án của tôi" (employee-view
// composition, default) vs "Tất cả" (whole claim pool).
type ProjectScope = "mine" | "global";

const SCOPE_OPTIONS: Array<{ key: ProjectScope; label: string }> = [
  { key: "mine", label: "Dự án của tôi" },
  { key: "global", label: "Tất cả" },
];

const ProjectsPageMobile = () => {
  const navigate = useNavigate();
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  // PAYSUB-155: quanly composes the list per tab; other partner roles keep
  // the single scoped list, no tabs.
  const isQuanly = authManager.getUserRole() === "quanly";
  const [scope, setScope] = useState<ProjectScope>("mine");

  const filterControls = useProjectFilters({
    initialFilters: { page: 1, pageSize: ITEMS_PER_PAGE },
  });

  const { data: response, isLoading, isError, isFetching, refetch } = useProjects(
    isQuanly ? { ...filterControls.apiFilters, scope } : filterControls.apiFilters,
  );
  const { data: summary, isLoading: summaryLoading } = usePartnerProjectSummary(isQuanly ? scope : undefined);
  const projects = response?.data || [];
  const pagination = response?.pagination;
  const currentPage = pagination?.page ?? filterControls.page;
  const totalPages = pagination?.totalPages ?? 1;
  const monthOptions = useMemo(() => generateMonthOptions(), []);

  const { openCreateProject, openPartnerProjectDetails } = useProjectModals();

  // PAYSUB-155: Thêm pulls the project's team into "Nhân viên của tôi"
  // instantly; Gỡ releases it after confirm. Shared hooks invalidate the
  // employee view caches and everything under ['projects'].
  const claimProject = useClaimProjectEmployees();
  const releaseProject = useReleaseProjectEmployees();
  const [releaseTarget, setReleaseTarget] = useState<Project | null>(null);
  const claimPendingId = claimProject.isPending && typeof claimProject.variables === "number"
    ? claimProject.variables
    : null;

  const handleToggleClaim = useCallback(
    (project: Project) => {
      if (project.is_claimed === true) {
        setReleaseTarget(project);
        return;
      }
      claimProject.mutate(project.id);
    },
    [claimProject],
  );

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filterControls.monthFilter) count++;
    return count;
  }, [filterControls.monthFilter]);

  const currentMonthLabel = useMemo(
    () => monthOptions.find((m) => m.value === filterControls.monthFilter)?.label ?? null,
    [monthOptions, filterControls.monthFilter],
  );

  // PAYSUB-155: rows without an access path (can_open=false) must not
  // navigate — the detail sheet (and bảng công behind it) 403s.
  const handleProjectClick = useCallback(
    (project: Project) => {
      if (project.can_open === false) return;
      openPartnerProjectDetails(project.id.toString());
    },
    [openPartnerProjectDetails],
  );

  if (isLoading && projects.length === 0) {
    return (
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-9 w-24" />
        </div>
        <div className="flex gap-2">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-14 w-20 shrink-0 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-11 w-full rounded-xl" />
        <div className="space-y-2">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <MobilePageShell className="space-y-3">
      {/* ── Header ── */}
      <MobilePageHeader
        title="Dự án"
        icon={Briefcase}
        actions={
          canPartnerManageProject() ? (
            <Button
              size="sm"
              className="h-11 px-4 shrink-0 rounded-xl"
              onClick={() => openCreateProject()}
            >
              <Plus className="h-4 w-4 mr-1" aria-hidden="true" />
              Thêm
            </Button>
          ) : undefined
        }
      />

      {/* ── PAYSUB-155: scope tabs (quanly only) ── */}
      {isQuanly && (
        <MobileSurface className="px-3 py-2">
          <div role="tablist" aria-label="Phạm vi danh sách dự án" className="grid grid-cols-2 gap-1 rounded-xl bg-muted/40 p-1">
            {SCOPE_OPTIONS.map((option) => {
              const active = scope === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setScope(option.key)}
                  className={cn(
                    "flex min-h-9 items-center justify-center rounded-lg px-2 text-xs font-semibold transition-colors outline-brand focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2",
                    active ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </MobileSurface>
      )}

      {/* ── Stats strip ── */}
      {!summaryLoading && summary && (
        <div className="px-4 pb-3">
          <MobileStatStrip
            items={[
              { key: "total", label: "Tổng", value: summary.total_projects.toLocaleString("vi-VN") },
              { key: "employees", label: "Nhân viên", value: summary.total_employees.toLocaleString("vi-VN") },
            ]}
          />
        </div>
      )}
      {summaryLoading && (
        <div className="grid grid-cols-2 gap-1.5 px-4 pb-3">
          {[...Array(2)].map((_, i) => (
            <Skeleton key={i} className="h-16 rounded-xl" />
          ))}
        </div>
      )}

      {/* ── Search + Filter (PAYSUB-131: bottom-sheet Search + "Lọc (N)") ── */}
      <MobileSurface className="flex gap-2 p-3">
        <MobileSearchSheet
          value={filterControls.searchTerm}
          onSearch={filterControls.setSearchTerm}
          placeholder="Tìm kiếm dự án..."
        />
        <MobileFilterTrigger
          activeCount={activeFilterCount}
          onClick={() => setFilterSheetOpen(true)}
        />
      </MobileSurface>

      {/* ── Active filter chips ── */}
      {activeFilterCount > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {currentMonthLabel && (
            <button
              type="button"
              className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-secondary px-3 text-xs font-semibold text-secondary-foreground touch-manipulation"
              onClick={() => filterControls.setMonthFilter(undefined)}
              aria-label={`Xóa lọc tháng ${currentMonthLabel}`}
            >
              {currentMonthLabel}
              <XClose className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          <button
            onClick={filterControls.clearFilters}
            className="min-h-11 px-1 text-xs text-muted-foreground underline underline-offset-2"
          >
            Xóa tất cả
          </button>
        </div>
      )}

      {/* ── Project list ── */}
      <div className="flex-1">
        {isError ? (
          <div role="alert">
            <ErrorState message="Không thể tải danh sách dự án. Vui lòng thử lại." onRetry={() => void refetch()} />
          </div>
        ) : (
        <ProjectMobileList
          projects={projects}
          onRowClick={handleProjectClick}
          onTimesheet={(project) => {
            // PAYSUB-155: rows without an access path must not navigate.
            if (project.can_open === false) return;
            navigate(`/timesheet?project=${project.id}`);
          }}
          onToggleClaim={isQuanly ? handleToggleClaim : undefined}
          claimPendingId={claimPendingId}
          emptyState={
            <EmptyState
              title="Không có dự án nào"
              description={filterControls.hasFilters
                ? "Không có dự án phù hợp. Thử thay đổi từ khóa hoặc xóa bộ lọc."
                : isQuanly && scope === "mine"
                  ? "Bạn chưa thêm dự án nào. Chuyển sang tab \"Tất cả\" và bấm \"+\" — không cần phê duyệt."
                  : "Bạn chưa được phân quyền truy cập vào dự án nào."}
              action={filterControls.hasFilters
                ? { label: "Xóa bộ lọc", onClick: filterControls.clearFilters }
                : isQuanly && scope === "mine"
                  ? { label: "Xem tất cả dự án", onClick: () => setScope("global") }
                  : undefined}
              size="sm"
            />
          }
        />
        )}

        {!isError && pagination && pagination.totalRecords > pagination.pageSize && (
          <div className="mt-3 flex items-center justify-between gap-3">
            <Button
              variant="outline"
              size="sm"
              className="h-11 min-w-11 rounded-xl px-3"
              onClick={() => filterControls.setPage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1 || isFetching}
              aria-label="Trang dự án trước"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only min-[360px]:not-sr-only">Trước</span>
            </Button>
            <p className="text-center text-xs text-muted-foreground tabular-nums">
              Trang {currentPage} / {totalPages}
              <span className="block">{pagination.totalRecords} dự án</span>
            </p>
            <Button
              variant="outline"
              size="sm"
              className="h-11 min-w-11 rounded-xl px-3"
              onClick={() => filterControls.setPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage >= totalPages || isFetching}
              aria-label="Trang dự án sau"
            >
              <span className="sr-only min-[360px]:not-sr-only">Sau</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        )}
        {pagination && pagination.totalRecords <= pagination.pageSize && projects.length > 0 && (
          <p className="py-3 text-center text-xs text-muted-foreground">
            {pagination.totalRecords} dự án
          </p>
        )}
      </div>

      {/* ── Filter sheet ── */}
      <Sheet open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[90dvh] overflow-y-auto rounded-t-2xl border-border bg-white px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-2 dark:bg-card"
        >
          <div className="mx-auto mt-2 mb-1 h-1 w-10 rounded-full bg-muted-foreground/30" />
          <SheetHeader className="pb-3">
            <SheetTitle className="text-base font-semibold text-center">Bộ lọc</SheetTitle>
          </SheetHeader>

          <div className="space-y-4">
            {/* Month */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tháng</label>
              <Select
                value={filterControls.monthFilter ?? "all"}
                onValueChange={(v) =>
                  filterControls.setMonthFilter(v === "all" ? undefined : v)
                }
              >
                <SelectTrigger className="h-11 rounded-xl">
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

            {/* Actions */}
            <div className="grid grid-cols-1 gap-3 pt-4 min-[380px]:grid-cols-2">
              <Button
                variant="outline"
                className="flex-1 h-11 rounded-xl"
                onClick={() => {
                  filterControls.clearFilters();
                  setFilterSheetOpen(false);
                }}
              >
                Xóa bộ lọc
              </Button>
              <Button
                className="flex-1 h-11 rounded-xl"
                onClick={() => setFilterSheetOpen(false)}
              >
                Áp dụng
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* ── PAYSUB-155: release confirm (same copy as desktop) ── */}
      <ConfirmDialog
        open={releaseTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReleaseTarget(null);
        }}
        title="Gỡ dự án khỏi danh sách?"
        description={
          releaseTarget
            ? `Toàn bộ nhân viên của dự án "${releaseTarget.name}" sẽ rời khỏi "Nhân viên của tôi". Bạn có thể thêm lại từ tab "Tất cả" bất kỳ lúc nào.`
            : ""
        }
        confirmText="Gỡ dự án"
        cancelText="Giữ lại"
        confirmVariant="destructive"
        loading={releaseProject.isPending}
        onConfirm={() => {
          if (!releaseTarget) return Promise.resolve();
          const target = releaseTarget;
          const { promise, resolve } = Promise.withResolvers<void>();
          releaseProject.mutate(target.id, { onSettled: () => resolve() });
          return promise;
        }}
      />
    </MobilePageShell>
  );
};

export default ProjectsPageMobile;
