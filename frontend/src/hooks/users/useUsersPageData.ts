import { useCallback, useMemo } from "react";
import { useUserFiltersWithBackend } from "@/hooks/users/useUserFiltersWithBackend";
import { useUserDataInfinite } from "@/hooks/users/useUserDataInfinite";
import { useUsersSummary } from "@/hooks/api/useUsers";
import { useUserExport } from "@/hooks/users/useUserExport";
import { useUserModals } from "@/hooks/useModalNavigation";

/**
 * Shared admin UsersPage core (desktop + mobile shells). Owns the filter
 * state, the infinite user-query wiring, the summary query, export, the
 * modal navigation and the load-more/active-filter-count helpers.
 * Shells only lay this out.
 */
export function useUsersPageData() {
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
  const { openUserDetails, openAddUser } = useUserModals();

  const { hasMore, isFetchingNextPage, fetchNextPage } = userData;
  const handleLoadMore = useCallback(() => {
    if (hasMore && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [hasMore, isFetchingNextPage, fetchNextPage]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filterState.role) count++;
    if (filterState.projectId) count++;
    return count;
  }, [filterState.role, filterState.projectId]);

  return {
    filterState,
    exportUsers,
    isExporting,
    userData,
    summaryData,
    summaryLoading,
    summaryError,
    openUserDetails,
    openAddUser,
    handleLoadMore,
    activeFilterCount,
  };
}
