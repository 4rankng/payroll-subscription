import { useState, useCallback, useMemo } from 'react';
import {
  useClaimProjectEmployees,
  useEmployees,
  useEmployeeSearch,
  useReleaseProjectEmployees,
  useRequestEmployeeAccess,
  useRevokeEmployeeAccess,
} from '@/hooks/api/useEmployees';
import { useProjectClaimPool } from '@/hooks/api/useProjectClaimPool';
import { useEmployeeModals } from '@/hooks/useModalNavigation';
import { useAuth } from '@/contexts';
import { getEmployeeProjects, type Employee } from '@/types/api/employee.types';
import { useDebounce } from '@/hooks/useDebounce';

/**
 * Shared partner EmployeesPage core (desktop + mobile shells): employee
 * list/search/filter/pagination state plus the PAYSUB-90 claim/release
 * orchestration that composes "Nhân viên của tôi". Shells only lay this out.
 */
export const usePartnerEmployeesData = (scope?: 'global') => {
  const [searchTerm, setSearchTerm] = useState('');
  const [projectId, setProjectId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'working' | 'unassigned' | undefined>(undefined);
  const [month, setMonth] = useState<string | undefined>(undefined);
  const [fromDate, setFromDate] = useState<string | undefined>(undefined);
  const [toDate, setToDate] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sortBy, setSortBy] = useState('created_at');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  // Debounce search term to avoid excessive API calls
  const debouncedSearchTerm = useDebounce(searchTerm, 300);

  // Use search API when there's a search term, otherwise use regular employees API
  const shouldUseSearch = debouncedSearchTerm.trim().length > 0;

  // Use the existing employees hook which calls /api/v1/employees with pagination
  const { data: employeesData, isLoading: isLoadingEmployees, error: employeesError, refetch: refetchEmployees } = useEmployees({
    page,
    pageSize,
    sortBy,
    sortOrder,
    projectId: projectId || undefined,
    status: statusFilter,
    month,
    fromDate,
    toDate,
    scope,
  });

  const { data: searchData, isLoading: isSearching, error: searchError, refetch: refetchSearch } = useEmployeeSearch(
    debouncedSearchTerm,
    {
      pageSize: 50,
      status: statusFilter,
      month,
      projectId: projectId || undefined,
      fromDate,
      toDate,
      sortBy,
      sortOrder,
      scope,
    }
  );

  // Use search data if searching, otherwise use regular data
  const employees = useMemo(() => {
    let rawData: Employee[] = [];
    if (shouldUseSearch) {
      rawData = searchData?.data || [];
    } else {
      rawData = employeesData?.data || [];
    }

    // Deduplicate by ID to prevent duplicate records
    const uniqueEmployees = rawData.reduce((acc: Employee[], current: Employee) => {
      const exists = acc.find(emp => emp.id === current.id);
      if (!exists) {
        acc.push(current);
      }
      return acc;
    }, []);

    return uniqueEmployees;
  }, [shouldUseSearch, searchData?.data, employeesData?.data]) as Employee[];

  // Get pagination info
  const pagination = useMemo(() => {
    if (shouldUseSearch) {
      return searchData?.pagination || { page: 1, pageSize: 50, totalPages: 1, totalRecords: 0 };
    }
    return employeesData?.pagination || { page: 1, pageSize: 20, totalPages: 1, totalRecords: 0 };
  }, [shouldUseSearch, searchData?.pagination, employeesData?.pagination]);
  
  const isLoading = shouldUseSearch ? isSearching : isLoadingEmployees;
  const error = shouldUseSearch ? searchError : employeesError;

  // Retry the query that backs the current view (search vs. plain list).
  const refetch = useCallback(() => {
    if (shouldUseSearch) {
      void refetchSearch();
    } else {
      void refetchEmployees();
    }
  }, [shouldUseSearch, refetchSearch, refetchEmployees]);

  const searchEmployees = useCallback((term: string) => {
    setSearchTerm(term);
    setPage(1); // Reset to first page when searching
  }, []);

  const clearSearch = useCallback(() => {
    setSearchTerm('');
    setPage(1); // Reset to first page when clearing search
  }, []);

  const filterByProject = useCallback((projectId: number | null) => {
    setProjectId(projectId);
    setPage(1); // Reset to first page when filtering
  }, []);

  const clearProjectFilter = useCallback(() => {
    setProjectId(null);
    setPage(1); // Reset to first page when clearing filter
  }, []);

  const updateStatusFilter = useCallback((status: 'working' | 'unassigned' | undefined) => {
    setStatusFilter(status);
    setPage(1); // Reset to first page when filtering
  }, []);

  const updateMonth = useCallback((monthValue: string | undefined) => {
    setMonth(monthValue);
    setPage(1); // Reset to first page when filtering
  }, []);

  const clearAllFilters = useCallback(() => {
    setProjectId(null);
    setStatusFilter(undefined);
    setMonth(undefined);
    setSearchTerm('');
    setSortBy('created_at');
    setSortOrder('desc');
    setPage(1);
  }, []);

  const handlePageChange = useCallback((newPage: number) => {
    setPage(newPage);
  }, []);

  const handlePageSizeChange = useCallback((newPageSize: number) => {
    setPageSize(newPageSize);
    setPage(1); // Reset to first page when changing page size
  }, []);

  const updateFromDate = useCallback((date: string | undefined) => {
    setFromDate(date);
    setPage(1); // Reset to first page when filtering
  }, []);

  const updateToDate = useCallback((date: string | undefined) => {
    setToDate(date);
    setPage(1); // Reset to first page when filtering
  }, []);

  const clearDateFilters = useCallback(() => {
    setFromDate(undefined);
    setToDate(undefined);
    setPage(1); // Reset to first page when clearing filters
  }, []);

  const handleSortChange = useCallback((newSortBy: string, newSortOrder: 'asc' | 'desc') => {
    setSortBy(newSortBy);
    setSortOrder(newSortOrder);
    setPage(1); // Reset to first page when sorting
  }, []);

  // ── PAYSUB-90 claim/release orchestration (shared by desktop + mobile) ──
  // Compose "Nhân viên của tôi" per project — claim a whole project's team or
  // release it, instantly, no approval step.
  const claimProject = useClaimProjectEmployees();
  const releaseProject = useReleaseProjectEmployees();
  const requestAccess = useRequestEmployeeAccess();
  const revokeAccess = useRevokeEmployeeAccess();
  const { openEmployeeDetails } = useEmployeeModals();
  const { user } = useAuth();
  // PAYSUB-134: the "+ Thêm dự án" picker draws from the claim pool (the
  // whole project list the claim API accepts), not the scoped project list —
  // a quanly adds any project team into their own view.
  const { data: claimPoolData } = useProjectClaimPool();

  const [releaseProjectTarget, setReleaseProjectTarget] = useState<{ id: number; name: string } | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Employee | null>(null);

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

  const handleClaim = useCallback(
    (employee: Employee) => {
      requestAccess.mutate(employee.id, {
        // A successful claim grants immediate detail access. Open the detail
        // sheet only after the server has persisted that permission, rather
        // than sending the partner to a predictable 403 first.
        onSuccess: () => openEmployeeDetails(employee.id.toString()),
      });
    },
    [openEmployeeDetails, requestAccess],
  );

  const handleClaimProject = useCallback(
    (projectId: number) => {
      claimProject.mutate(projectId);
    },
    [claimProject],
  );

  const handleReleaseProject = useCallback((projectId: number): Promise<void> => {
    const { promise, resolve } = Promise.withResolvers<void>();
    releaseProject.mutate(projectId, { onSettled: () => resolve() });
    return promise;
  }, [releaseProject]);

  const handleRemoveEmployee = useCallback(
    (employee: Employee): Promise<void> => {
      if (!user?.id) return Promise.resolve();
      const { promise, resolve } = Promise.withResolvers<void>();
      revokeAccess.mutate(
        { employeeId: employee.id, userId: Number(user.id) },
        { onSettled: () => resolve() },
      );
      return promise;
    },
    [revokeAccess, user],
  );

  return {
    employees,
    pagination,
    isLoading,
    error,
    refetch,
    searchEmployees,
    clearSearch,
    searchTerm,
    projectId,
    filterByProject,
    clearProjectFilter,
    // New filter controls
    statusFilter,
    month,
    fromDate,
    toDate,
    updateStatusFilter,
    updateMonth,
    updateFromDate,
    updateToDate,
    clearAllFilters,
    clearDateFilters,
    isSearching: shouldUseSearch && isSearching,
    handlePageChange,
    handlePageSizeChange,
    // Sort controls
    sortBy,
    sortOrder,
    handleSortChange,
    // PAYSUB-90 claim/release orchestration
    claimPending: requestAccess.isPending,
    releasePending: releaseProject.isPending,
    removePending: revokeAccess.isPending,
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
  };
};
