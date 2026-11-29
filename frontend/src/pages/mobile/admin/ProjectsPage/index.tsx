import { useState, useEffect, useMemo, useCallback } from "react";
import { MobilePageHeader } from "@/components/shared/MobilePageHeader";
import { MobileSearchInput } from "@/components/shared/MobileSearchInput";
import { useSearchParams, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
import { ProjectMobileList } from "@/components/projects/ProjectMobileList";
import { EmptyState } from "@/components/shared/EmptyState";
import { ErrorState } from "@/components/ui/error-state";
import { useProjects } from "@/hooks/api/useProjects";
import { useProjectFilters } from "@/hooks/projects/useProjectFilters";
import { useProjectModals } from "@/hooks/useModalNavigation";
import { getConsoleKicker } from "@/lib/console";
import { generateMonthOptions } from "@/utils/dateHelpers";
import { Briefcase01, ChevronLeft, ChevronRight, FilterLines, Plus, XClose } from "@untitledui/icons";
import type { Project } from "@/types/api/project.types";

const ITEMS_PER_PAGE = 20;

const ProjectsPageMobile = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const filterControls = useProjectFilters({ initialFilters: { page: 1, pageSize: ITEMS_PER_PAGE } });
  const { data: response, isLoading, isError, isFetching, refetch } = useProjects(filterControls.apiFilters);
  const projects = response?.data || [];
  const monthOptions = useMemo(() => generateMonthOptions(), []);
  const { openCreateProject, openProjectDetails } = useProjectModals();

  const pagination = response?.pagination;
  const currentPage = pagination?.page ?? filterControls.page;
  const totalPages = pagination?.totalPages ?? 1;

  // Handle URL params from dashboard
  useEffect(() => {
    const action = searchParams.get("action");
    if (action === "add") {
      const p = new URLSearchParams(searchParams);
      p.delete("action");
      p.set("modal", "project_create");
      setSearchParams(p, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const activeFilterCount = useMemo(() => {
    let c = 0;
    if (filterControls.monthFilter) c++;
    return c;
  }, [filterControls.monthFilter]);
  const currentMonthLabel = useMemo(
    () => monthOptions.find((m) => m.value === filterControls.monthFilter)?.label ?? null,
    [monthOptions, filterControls.monthFilter],
  );

  const handleProjectClick = useCallback(
    (project: Project) => openProjectDetails(project.id.toString()),
    [openProjectDetails],
  );

  if (isLoading && projects.length === 0) {
    return (
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-9 w-24" />
        </div>
        <Skeleton className="h-11 w-full rounded-xl" />
        <div className="console-panel p-3">
          <div className="space-y-2">{[...Array(6)].map((_, i) => <Skeleton key={i} className="h-14 w-full rounded-xl" />)}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col pb-[calc(6rem+env(safe-area-inset-bottom))]">
      {/* Header */}
      <MobilePageHeader
        title="Dự án"
        icon={Briefcase01}
        kicker={getConsoleKicker(location.pathname)}
        actionsLayout="inline"
        actions={
          <Button
            size="sm"
            className="h-11 min-h-11 shrink-0 rounded-xl px-3 shadow-sm"
            onClick={() => openCreateProject()}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Tạo dự án
          </Button>
        }
      />

      {/* Search + filter */}
      <div className="flex gap-2 px-4 py-3">
        <MobileSearchInput
          value={filterControls.searchTerm}
          onSearch={filterControls.setSearchTerm}
          placeholder="Tìm kiếm dự án..."
        />
        <Button variant="outline" size="icon" className="h-11 w-11 rounded-xl border-border bg-card shrink-0 relative" onClick={() => setFilterSheetOpen(true)} aria-label="Bộ lọc">
          <FilterLines className="h-4 w-4" aria-hidden="true" />
          {activeFilterCount > 0 && (
            <span className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-primary text-xs text-white flex items-center justify-center font-bold">{activeFilterCount}</span>
          )}
        </Button>
      </div>

      {/* Active filter chips */}
      {activeFilterCount > 0 && (
        <div className="px-4 pb-3 flex gap-2 flex-wrap">
          {currentMonthLabel && (
            <button type="button" className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-secondary px-3 text-xs font-semibold text-secondary-foreground" onClick={() => filterControls.setMonthFilter(undefined)} aria-label={`Xóa lọc tháng ${currentMonthLabel}`}>
              {currentMonthLabel}<XClose className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          <button onClick={filterControls.clearFilters} className="min-h-11 px-1 text-xs text-muted-foreground underline underline-offset-2">Xóa tất cả</button>
        </div>
      )}

      {/* List */}
      <div className="flex-1 px-4">
        {isError ? (
          <div role="alert">
            <ErrorState message="Không thể tải danh sách dự án. Vui lòng thử lại." onRetry={() => void refetch()} />
          </div>
        ) : (
        <ProjectMobileList
          projects={projects}
          onRowClick={handleProjectClick}
          emptyState={
            <EmptyState
              title="Không tìm thấy dự án nào"
              description={filterControls.hasFilters
                ? "Không có dự án phù hợp. Thử thay đổi từ khóa hoặc xóa bộ lọc."
                : "Hãy tạo dự án đầu tiên để bắt đầu quản lý."}
              action={filterControls.hasFilters
                ? { label: "Xóa bộ lọc", onClick: filterControls.clearFilters }
                : { label: "Tạo dự án", onClick: () => openCreateProject() }}
              size="sm"
            />
          }
        />
        )}
        {!isError && pagination && pagination.totalRecords > pagination.pageSize && (
          <nav aria-label="Phân trang dự án" className="mt-3 flex items-center justify-between gap-3">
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
            <p className="text-center text-xs text-muted-foreground tabular-nums" aria-live="polite">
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
          </nav>
        )}
        {!isError && projects.length > 0 && (!pagination || pagination.totalRecords <= pagination.pageSize) && (
          <p className="text-center py-3 text-xs text-muted-foreground">{pagination?.totalRecords ?? projects.length} dự án</p>
        )}
      </div>

      {/* Filter sheet */}
      <Sheet open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[85dvh] overflow-y-auto rounded-t-2xl px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        >
          <SheetHeader className="pb-4"><SheetTitle>Bộ lọc</SheetTitle></SheetHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Tháng</label>
              <Select value={filterControls.monthFilter ?? "all"} onValueChange={(v) => filterControls.setMonthFilter(v === "all" ? undefined : v)}>
                <SelectTrigger className="h-11"><SelectValue placeholder="Tất cả tháng" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả tháng</SelectItem>
                  {monthOptions.map((opt) => <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Sắp xếp</label>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <Select
                  value={filterControls.sortBy}
                  onValueChange={filterControls.setSortBy}
                >
                  <SelectTrigger className="h-11 min-w-0">
                    <SelectValue placeholder="Sắp xếp theo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="name">Tên dự án</SelectItem>
                    <SelectItem value="client_name">Khách hàng</SelectItem>
                    <SelectItem value="created_at">Ngày tạo</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 min-w-20"
                  onClick={() =>
                    filterControls.setSortOrder(
                      filterControls.sortOrder === "asc" ? "desc" : "asc",
                    )
                  }
                >
                  {filterControls.sortOrder === "asc" ? "Tăng" : "Giảm"}
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 pt-2 min-[380px]:grid-cols-2">
              <Button variant="outline" className="flex-1 h-11" onClick={() => { filterControls.clearFilters(); setFilterSheetOpen(false); }}>Xóa bộ lọc</Button>
              <Button className="flex-1 h-11 btn-admin-primary" onClick={() => setFilterSheetOpen(false)}>Áp dụng</Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default ProjectsPageMobile;
