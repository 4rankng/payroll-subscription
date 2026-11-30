import { ErrorState } from "@/components/ui/error-state";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import {
  AdminPageCanvas,
  AdminPageHeaderCard,
  AdminSectionCard,
  AdminFilterRow,
} from "@/components/shared/AdminPageFrame";
import { UserPageHeader } from "@/components/users/UserPageHeader";
import { UserStatsCards } from "@/components/users/UserStatsCards";
import { UserFiltersBar } from "@/components/users/UserFiltersBar";
import { useUserDataInfinite } from "@/hooks/users/useUserDataInfinite";
import { useUserModals } from "@/hooks/useModalNavigation";
import { useUserFiltersWithBackend } from "@/hooks/users/useUserFiltersWithBackend";
import { useUserExport } from "@/hooks/users/useUserExport";
import { useUsersSummary, useResetPassword } from "@/hooks/api/useUsers";
import { createUserColumns } from "@/config/user-table-columns";
import { createUserMobileConfig } from "@/config/user-table-mobile";
import { Skeleton } from "@/components/ui/skeleton";
import { RefreshCw05 } from "@untitledui/icons";
import { EmptyState } from "@/components/shared/EmptyState";
import { useCallback, useMemo } from "react";
import { useTableSorting } from "@/utils/sorting";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";
import { useMediaQuery } from "@/hooks/useBreakpoint";
import { useAuth } from "@/contexts";
import { canManageUsers } from "@/lib/permissions";

const UsersPage = () => {
  // PRD §5.3 (PAYSUB-38 AC-02): admin AND giamdoc hold full user-management
  // control — both get "Thêm người dùng"; quanly/ketoan stay outside.
  const { user } = useAuth();
  const canAddUser = canManageUsers(user?.role);
  const filterState = useUserFiltersWithBackend();
  const { exportUsers, isExporting } = useUserExport();
  const userData = useUserDataInfinite({
    pageSize: filterState.filters.pageSize,
    sortBy: filterState.filters.sortBy,
    sortOrder: filterState.filters.sortOrder,
    search: filterState.filters.search,
    role: filterState.filters.role,
    last_login_today: filterState.filters.last_login_today,
  });
  const {
    data: summaryData,
    isLoading: summaryLoading,
    error: summaryError,
  } = useUsersSummary();
  const resetPasswordMutation = useResetPassword();
  const { openUserDetails, openAddUser } = useUserModals();

  const handleResetPassword = (userId: number, password: string) => {
    resetPasswordMutation.mutate({ id: userId, password });
  };

  const handleRoleSelect = useCallback(
    (role?: "admin" | "quanly" | "ketoan" | "nhanvien" | "giamdoc") => {
      filterState.setRole(role);
    },
    [filterState],
  );

  const handleDropdownRoleChange = useCallback(
    (role: "admin" | "quanly" | "ketoan" | "nhanvien" | "giamdoc" | undefined) => {
      filterState.setRole(role);
    },
    [filterState],
  );

  const columns = createUserColumns();
  const mobileConfig = createUserMobileConfig();

  // Console table contract: hide low-value columns at narrow desktop widths
  // instead of a horizontal rail (the detail sheet keeps every field).
  const isBelowLg = useMediaQuery("(max-width: 1023.98px)");
  const isBelowXl = useMediaQuery("(max-width: 1279.98px)");
  const desktopColumns = useMemo(
    () =>
      columns.filter(
        (column) =>
          !(isBelowLg && column.id === "current_project_names") &&
          !(isBelowXl && column.id === "created_at"),
      ),
    [columns, isBelowLg, isBelowXl],
  );

  const { sorting, onSortingChange } = useTableSorting(
    filterState.sortBy,
    filterState.sortOrder,
    filterState.onSortChange,
  );

  const { observerRef } = useInfiniteScroll({
    hasMore: !userData.error && userData.hasMore,
    isLoading: userData.isFetchingNextPage,
    onLoadMore: () => {
      userData.fetchNextPage();
    },
    threshold: 0.1,
    rootMargin: "200px",
  });

  if (userData.isLoading && userData.users.length === 0) {
    return (
      <AdminPageCanvas>
        <AdminPageHeaderCard>
          <Skeleton className="h-8 w-64" />
          <Skeleton className="mt-2 h-4 w-96" />
        </AdminPageHeaderCard>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-[52px] rounded-lg border border-border/60 bg-card px-3 py-2.5">
              <Skeleton className="h-2.5 w-16" />
            </div>
          ))}
        </div>
        <AdminSectionCard>
          <Skeleton className="m-3 h-11 rounded-lg sm:m-4" />
          <Skeleton className="m-3 h-96 rounded-lg sm:m-4" />
        </AdminSectionCard>
      </AdminPageCanvas>
    );
  }

  return (
    <AdminPageCanvas>
      <AdminPageHeaderCard>
        <UserPageHeader
          onAddUser={canAddUser ? () => openAddUser() : undefined}
          onExportUsers={() => exportUsers(filterState.filters)}
          isExporting={isExporting}
          totalUsers={summaryData?.total_users}
        />
      </AdminPageHeaderCard>

      <UserStatsCards
        stats={summaryData}
        isLoading={summaryLoading}
        error={!!summaryError}
        onRoleSelect={handleRoleSelect}
        selectedRole={filterState.role}
        lastLoginToday={filterState.lastLoginToday}
      />

      <AdminSectionCard aria-label="Danh sách người dùng">
        <AdminFilterRow>
          <p className="text-sm font-semibold text-foreground">Danh sách</p>
          <div className="flex flex-1 items-center justify-end">
            <UserFiltersBar
              search={filterState.search}
              onSearchChange={filterState.setSearch}
              role={filterState.role}
              onRoleChange={handleDropdownRoleChange}
              projectId={filterState.projectId}
              onProjectChange={filterState.setProjectId}
              onClearFilters={filterState.clearFilters}
              hasActiveFilters={filterState.hasActiveFilters}
              hideRoleFilter={false}
            />
          </div>
        </AdminFilterRow>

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
        {(!userData.error || userData.users.length > 0) && <ResponsiveTable
          data={userData.users}
          columns={desktopColumns}
          mobileFields={mobileConfig.mobileFields}
          rowTitle={mobileConfig.rowTitle}
          rowSubtitle={mobileConfig.rowSubtitle}
          getRowId={(row) => String(row.id)}
          onRowClick={(user) => openUserDetails(user.id.toString())}
          sorting={sorting}
          onSortingChange={onSortingChange}
          emptyState={
            <EmptyState
              title="Không tìm thấy người dùng nào"
              description={filterState.hasActiveFilters
                ? "Không có kết quả phù hợp với bộ lọc của bạn."
                : "Hãy tạo người dùng đầu tiên để bắt đầu quản lý."}
              size="sm"
            />
          }
          accordionType="single"
          embedded
          variant="console"
        />}

        {!userData.error && userData.hasMore && !userData.isFetchingNextPage && (
          <div ref={observerRef} className="h-px w-full" aria-hidden="true" />
        )}

        {userData.isFetchingNextPage && (
          <div className="flex items-center justify-center border-t border-utility-gray-200 py-4">
            <RefreshCw05 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />
            <span className="ml-2 text-sm text-muted-foreground">
              Đang tải thêm...
            </span>
          </div>
        )}

        {!userData.error && !userData.hasMore &&
          !userData.isFetchingNextPage &&
          userData.users.length > 0 && (
            <p className="border-t border-utility-gray-200 py-3 text-center text-xs text-muted-foreground">
              {userData.users.length} người dùng
            </p>
          )}
      </AdminSectionCard>
    </AdminPageCanvas>
  );
};

export default UsersPage;
