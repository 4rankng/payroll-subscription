import { ErrorState } from "@/components/ui/error-state";
import { useState, useCallback, useMemo } from "react";
import { MobilePageHeader } from "@/components/shared/MobilePageHeader";
import { MobileStatStrip } from "@/components/shared/MobileStatStrip";
import { MobileSearchInput } from "@/components/shared/MobileSearchInput";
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
import { UserMobileList } from "@/components/users/UserMobileList";
import { EmptyState } from "@/components/shared/EmptyState";
import { useUserDataInfinite } from "@/hooks/users/useUserDataInfinite";
import { useUserModals } from "@/hooks/useModalNavigation";
import { useUserFiltersWithBackend } from "@/hooks/users/useUserFiltersWithBackend";
import { useUserExport } from "@/hooks/users/useUserExport";
import { useAllProjects } from "@/hooks/api/useProjects";
import { useUsersSummary } from "@/hooks/api/useUsers";
import { useLocation } from "react-router-dom";
import { getConsoleKicker } from "@/lib/console";
import { useAuth } from "@/contexts";
import { canManageUsers } from "@/lib/permissions";
import { Download01, FilterLines, Plus, Users01, XClose } from "@untitledui/icons";
import { SearchableSelect } from "@/components/ui/searchable-select";

const UsersPageMobile = () => {
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const { pathname } = useLocation();
  // PRD §5.3 (PAYSUB-38 AC-02): admin AND giamdoc get "Thêm người dùng".
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const canAddUser = canManageUsers(user?.role);

  const filterState = useUserFiltersWithBackend();
  const { exportUsers, isExporting } = useUserExport();
  const { data: projectsData } = useAllProjects();
  const userData = useUserDataInfinite({
    pageSize: filterState.filters.pageSize,
    sortBy: filterState.filters.sortBy,
    sortOrder: filterState.filters.sortOrder,
    search: filterState.filters.search,
    role: filterState.filters.role,
    last_login_today: filterState.filters.last_login_today,
  });
  const { data: summaryData, isLoading: summaryLoading } = useUsersSummary();
  const { openUserDetails, openAddUser } = useUserModals();

  const handleRoleSelect = useCallback(
    (role?: "admin" | "quanly" | "ketoan" | "giamdoc" | "nhanvien") => {
      filterState.setLastLoginToday(false);
      filterState.setRole(role);
    },
    [filterState],
  );

  const { hasMore, isFetchingNextPage, fetchNextPage } = userData;
  const handleLoadMore = useCallback(() => {
    if (hasMore && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [hasMore, isFetchingNextPage, fetchNextPage]);

  const stats = useMemo(() => {
    if (!summaryData) return [];
    return [
      {
        label: "Tổng",
        value: summaryData.total_users || 0,
        role: null as "admin" | "quanly" | "ketoan" | "giamdoc" | "nhanvien" | null,
      },
      // Admin count is an admin-only metric; other roles get the strip
      // without it, and MobileStatStrip recomputes its column count.
      ...(isAdmin
        ? [{
            label: "Quản trị",
            value: summaryData.total_admins || 0,
            role: "admin" as const,
          }]
        : []),
      {
        label: "Quản lý",
        value: summaryData.total_partners || 0,
        role: "quanly" as const,
      },
      {
        label: "Kế toán",
        value: summaryData.total_ketoans || 0,
        role: "ketoan" as const,
      },
      {
        label: "Giám đốc",
        value: summaryData.total_giamdocs || 0,
        role: "giamdoc" as const,
      },
      {
        label: "Nhân viên",
        value: summaryData.total_employees || 0,
        role: "nhanvien" as const,
      },
    ];
  }, [summaryData, isAdmin]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filterState.role) count++;
    if (filterState.projectId) count++;
    return count;
  }, [filterState.role, filterState.projectId]);

  if (userData.isLoading && userData.users.length === 0) {
    return (
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-7 w-32" />
          <Skeleton className="h-9 w-16" />
        </div>
        <div className="grid grid-cols-3 overflow-hidden rounded-lg border border-border bg-card">
          {[...Array(6)].map((_, i) => (
            <div key={i} className={i > 0 ? "flex min-h-16 flex-col justify-center gap-1.5 border-l border-border px-2 py-2.5" : "flex min-h-16 flex-col justify-center gap-1.5 px-2 py-2.5"}>
              <Skeleton className="h-2.5 w-10" />
              <Skeleton className="h-3.5 w-8" />
            </div>
          ))}
        </div>
        <Skeleton className="h-11 w-full rounded-lg" />
        <div className="space-y-2">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col pb-[calc(6rem+env(safe-area-inset-bottom))]">
      {/* Header */}
      <MobilePageHeader
        title="Người dùng"
        kicker={getConsoleKicker(pathname)}
        icon={Users01}
        actions={
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="h-11 w-9 px-0 shrink-0"
              onClick={() => exportUsers(filterState.filters)}
              aria-label="Xuất danh sách người dùng"
              disabled={isExporting}
            >
              <Download01 className="h-4 w-4" aria-hidden="true" />
            </Button>
            {canAddUser && (
              <Button
                size="sm"
                className="h-11 w-9 px-0 btn-admin-primary shrink-0"
                onClick={() => openAddUser()}
                aria-label="Thêm người dùng"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        }
      />

      {/* Stats strip */}
      {!summaryLoading && stats.length > 0 && (
        <div className="px-4 pb-3">
          <MobileStatStrip
            columns={3}
            items={stats.map((stat) => {
              const isActive =
                stat.role !== null && filterState.role === stat.role;
              return {
                key: stat.label,
                label: stat.label,
                value: stat.value.toLocaleString("vi-VN"),
                active: isActive,
                onClick: () => {
                  if (stat.role === null) {
                    handleRoleSelect(undefined);
                    return;
                  }
                  handleRoleSelect(isActive ? undefined : stat.role);
                },
              };
            })}
          />
        </div>
      )}
      {summaryLoading && (
        <div className="grid grid-cols-3 overflow-hidden rounded-lg border border-border bg-card mx-4 mb-3">
          {[...Array(6)].map((_, i) => (
            <div key={i} className={i > 0 ? "flex min-h-16 flex-col justify-center gap-1.5 border-l border-border px-2 py-2.5" : "flex min-h-16 flex-col justify-center gap-1.5 px-2 py-2.5"}>
              <Skeleton className="h-2.5 w-10" />
              <Skeleton className="h-3.5 w-8" />
            </div>
          ))}
        </div>
      )}

      {/* Search + filter */}
      <div className="px-4 pb-3 flex gap-2">
        <MobileSearchInput
          value={filterState.search}
          onSearch={filterState.setSearch}
          placeholder="Tìm tên, email..."
        />
        <Button
          variant="outline"
          size="icon"
          className="h-11 w-11 rounded-lg border-border/60 bg-card shrink-0 relative"
          onClick={() => setFilterSheetOpen(true)}
          aria-label="Bộ lọc"
        >
            <FilterLines className="h-4 w-4" aria-hidden="true" />
            {activeFilterCount > 0 && (
              <span className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-primary text-xs text-white flex items-center justify-center font-bold">
                {activeFilterCount}
              </span>
            )}
          </Button>
      </div>

      {/* Active filter chips */}
      {activeFilterCount > 0 && (
        <div className="px-4 pb-3 flex gap-2 flex-wrap">
          {filterState.role && (
            <button
              type="button"
              aria-label="Xóa lọc vai trò"
              className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-secondary px-3 text-xs font-semibold text-secondary-foreground"
              onClick={() => filterState.setRole(undefined)}
            >
              {
                {
                  admin: "Quản trị viên",
                  quanly: "Quản lý",
                  ketoan: "Kế toán",
                  nhanvien: "Nhân viên",
                  giamdoc: "Giám đốc",
                }[filterState.role]
              }
              <XClose className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          {filterState.projectId !== undefined && (
            <button
              type="button"
              aria-label="Xóa lọc dự án"
              className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-secondary px-3 text-xs font-semibold text-secondary-foreground"
              onClick={() => filterState.setProjectId(undefined)}
            >
              {projectsData?.find((p) => p.id === filterState.projectId)?.name ?? "Dự án"}
              <XClose className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
          <button
            onClick={filterState.clearFilters}
            className="min-h-11 px-1 text-xs text-muted-foreground underline underline-offset-2"
          >
            Xóa tất cả
          </button>
        </div>
      )}

      {/* List with infinite scroll */}
      <div className="flex-1 px-4">
        {userData.error && (
          <div role="alert">
            <ErrorState
              message={userData.isFetchNextPageError
                ? "Không thể tải thêm người dùng. Danh sách đã tải vẫn được giữ lại."
                : "Không thể tải danh sách người dùng. Vui lòng thử lại."}
              onRetry={() => void (userData.isFetchNextPageError ? userData.fetchNextPage() : userData.refetch())}
              className="px-4"
            />
          </div>
        )}
        {(!userData.error || userData.users.length > 0) && <UserMobileList
          users={userData.users}
          onRowClick={(user) => openUserDetails(user.id.toString())}
          emptyState={
            <EmptyState
              title="Không tìm thấy người dùng nào"
              description={filterState.hasActiveFilters
                ? "Không có kết quả phù hợp."
                : "Hãy tạo người dùng đầu tiên."}
              size="sm"
            />
          }
        />}
        {!userData.error && userData.hasMore && (
          <div className="flex justify-center py-4">
            <Button
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={handleLoadMore}
              disabled={userData.isFetchingNextPage}
            >
              {userData.isFetchingNextPage ? (
                <>
                  <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                  Đang tải...
                </>
              ) : (
                "Tải thêm"
              )}
            </Button>
          </div>
        )}
        {userData.isFetchingNextPage && (
          <div className="flex justify-center py-2">
            <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          </div>
        )}
        {!userData.error && !userData.hasMore &&
          !userData.isFetchingNextPage &&
          userData.users.length > 0 && (
            <p className="text-center py-3 text-xs text-muted-foreground">
              {userData.users.length} người dùng
            </p>
          )}
      </div>

      {/* Filter sheet */}
      <Sheet open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[90dvh] overflow-y-auto rounded-t-2xl px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
        >
          <SheetHeader className="pb-4">
            <SheetTitle>Bộ lọc</SheetTitle>
          </SheetHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Vai trò</label>
              <Select
                value={filterState.role ?? "all"}
                onValueChange={(v) =>
                  filterState.setRole(
                    v === "all"
                      ? undefined
                      : (v as "admin" | "quanly" | "ketoan" | "nhanvien" | "giamdoc"),
                  )
                }
              >
                <SelectTrigger aria-label="Lọc vai trò người dùng" className="h-11">
                  <SelectValue placeholder="Tất cả vai trò" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả vai trò</SelectItem>
                  <SelectItem value="admin">Quản trị viên</SelectItem>
                  <SelectItem value="quanly">Quản lý</SelectItem>
                  <SelectItem value="ketoan">Kế toán</SelectItem>
                  <SelectItem value="nhanvien">Nhân viên</SelectItem>
                  <SelectItem value="giamdoc">Giám đốc</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Dự án</label>
              <SearchableSelect
                value={filterState.projectId !== undefined ? filterState.projectId.toString() : "all"}
                onChange={(v) =>
                  filterState.setProjectId(v === "all" ? undefined : parseInt(v))
                }
                searchPlaceholder="Tìm dự án..."
                emptyMessage="Không tìm thấy dự án."
                triggerAriaLabel="Lọc dự án người dùng"
                options={[
                  { value: "all", label: "Tất cả dự án" },
                  ...(projectsData ?? []).map((p) => ({
                    value: p.id.toString(),
                    label: p.name,
                  })),
                ]}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Sắp xếp</label>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <Select
                  value={filterState.sortBy}
                  onValueChange={(value) =>
                    filterState.onSortChange(value, filterState.sortOrder)
                  }
                >
                  <SelectTrigger aria-label="Sắp xếp người dùng" className="h-11 min-w-0">
                    <SelectValue placeholder="Sắp xếp theo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="username">Người dùng</SelectItem>
                    <SelectItem value="role">Vai trò</SelectItem>
                    <SelectItem value="last_login">Hoạt động cuối</SelectItem>
                    <SelectItem value="created_at">Ngày tạo</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 min-w-20"
                  onClick={() =>
                    filterState.onSortChange(
                      filterState.sortBy,
                      filterState.sortOrder === "asc" ? "desc" : "asc",
                    )
                  }
                >
                  {filterState.sortOrder === "asc" ? "Tăng" : "Giảm"}
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 pt-2 min-[380px]:grid-cols-2">
              <Button
                variant="outline"
                className="flex-1 h-11"
                onClick={() => {
                  filterState.clearFilters();
                  setFilterSheetOpen(false);
                }}
              >
                Xóa bộ lọc
              </Button>
              <Button
                className="flex-1 h-11 btn-admin-primary"
                onClick={() => setFilterSheetOpen(false)}
              >
                Áp dụng
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default UsersPageMobile;
