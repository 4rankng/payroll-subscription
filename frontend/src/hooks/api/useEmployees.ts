import {
  useMutation,
  useQuery,
  useQueryClient,
  useInfiniteQuery,
} from "@tanstack/react-query";
import { employeeService } from "@/services/api/employee.service";
import { projectEmployeeService } from "@/services/api/project-employee.service";
import { useDebounce } from "@/hooks/useDebounce";
import { QueryKeys } from "@/lib/queryKeys";
import type {
  CreateEmployeeData,
  UpdateEmployeeData,
  EmployeeFilters,
  EmployeePayrollFilters,
  EmployeeProjectsResponse,
  Employee,
  EmployeeTimesheetFilters,
  EmployeesResponse,
  EmployeeSummary,
  EmployeeCurrentProjectsResponse,
  EmployeeCurrentProjectsFilters,
  GrantEmployeeAccessData,
} from "@/types/api/employee.types";
import type { EmployeeProjectListParams } from "@/types/api/project-employee.types";
import {
  addItemToList,
  updateItemInList,
  removeItemFromList,
  updateSummaryCount,
} from "@/utils/cacheUpdates";
import {
  showErrorNotification,
  showSuccessNotification,
} from "@/utils/error-handler";
import { invalidateEmployeeLists, invalidateGlobalStats } from "@/hooks/api/invalidationHelpers";
import { authManager } from "@/lib/auth";
import { canViewEmployees } from "@/lib/permissions";

// Get employees summary
export const useEmployeesSummary = () => {
  const userRole = authManager.getUserRole();
  const hasPermission = canViewEmployees(userRole);

  return useQuery({
    queryKey: QueryKeys.employees.summary(),
    queryFn: () => employeeService.getSummary(),
    enabled: hasPermission,
    retry: false,
  });
};

// Get paginated employees list
export const useEmployees = (filters?: EmployeeFilters) => {
  const userRole = authManager.getUserRole();
  // Read access: ketoan/giamdoc read the same list (incl. the global pool);
  // writes are gated separately at the action sites.
  const hasPermission = canViewEmployees(userRole);

  return useQuery({
    queryKey: QueryKeys.employees.list(filters),
    queryFn: () => employeeService.getEmployees(filters),
    enabled: hasPermission,
    retry: false,
  });
};

// Hook that returns both data and pagination
export const useEmployeesWithPagination = (filters?: EmployeeFilters) => {
  return useQuery<EmployeesResponse>({
    queryKey: QueryKeys.employees.list(filters),
    queryFn: () => employeeService.getEmployees(filters),
  });
};

// Get infinite paginated employees list (for infinite scroll)
export const useEmployeesInfinite = (
  filters?: Omit<EmployeeFilters, "page">,
) => {
  const pageSize = filters?.pageSize || 20;

  return useInfiniteQuery({
    queryKey: QueryKeys.employees.infiniteList(filters),
    queryFn: ({ pageParam = 1 }) =>
      employeeService.getEmployees({
        ...filters,
        page: pageParam,
        pageSize,
      }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      if (!lastPage?.pagination) return undefined;
      const { page, totalPages } = lastPage.pagination;
      return page < totalPages ? page + 1 : undefined;
    },
  });
};

// Get active employees with an empty mobile
export const useEmployeesWithMissingMobile = (
  filters?: EmployeeFilters,
) => {
  return useQuery({
    queryKey: QueryKeys.employees.missingMobile(filters),
    queryFn: () => employeeService.getEmployeesWithMissingMobile(filters),
  });
};

// Get duplicate mobile groups (one phone number carried by more than one employee)
export const useEmployeesWithDuplicateMobiles = () => {
  return useQuery({
    queryKey: QueryKeys.employees.duplicateMobiles(),
    queryFn: () => employeeService.getDuplicateMobiles(),
  });
};

// Search employees with debounced search term (500ms delay)
export const useEmployeeSearch = (
  searchTerm: string,
  filters?: Partial<EmployeeFilters>,
) => {
  const debouncedSearchTerm = useDebounce(searchTerm, 500);

  const searchParams = {
    search: debouncedSearchTerm,
    ...(filters || {}),
  };

  return useQuery({
    queryKey: QueryKeys.employees.search(searchParams),
    queryFn: () => employeeService.searchEmployees(searchParams),
    enabled: debouncedSearchTerm.trim().length > 0, // Only search when there's a debounced search term
  });
};

// Get single employee
export const useEmployee = (id: number, enabled = true) => {
  return useQuery({
    queryKey: QueryKeys.employees.detail(id),
    queryFn: () => employeeService.getEmployeeById(id),
    enabled,
    // Don't retry detail fetches — a 403 (partner scope gap) or 404 should
    // surface immediately as an error state instead of silently hanging.
    retry: false,
  });
};

// Get individual employee summary
export const useEmployeeSummary = (id: number, enabled = true) => {
  return useQuery({
    queryKey: QueryKeys.employees.employeeSummary(id),
    queryFn: () => employeeService.getEmployeeSummaryById(id),
    enabled,
    retry: false,
  });
};

// Get employee projects
export const useEmployeeProjects = (
  id: number,
  params?: {
    status?: "active" | "ended" | "inactive";
    page?: number;
    pageSize?: number;
  },
  enabled = true,
) => {
  return useQuery({
    queryKey: QueryKeys.employees.projects(id, params as EmployeeProjectListParams),
    queryFn: () => employeeService.getEmployeeProjects(id, params),
    enabled,
  });
};

// Get employee current projects with timesheets
export const useEmployeeCurrentProjects = (
  id: number,
  filters?: EmployeeCurrentProjectsFilters,
  enabled = true,
) => {
  return useQuery({
    queryKey: QueryKeys.employees.currentProjects(id, filters),
    queryFn: () => employeeService.getEmployeeCurrentProjects(id, filters),
    enabled,
  });
};

// Get employee payroll history
export const useEmployeePayroll = (
  id: number,
  filters?: EmployeePayrollFilters,
  enabled = true,
) => {
  return useQuery({
    queryKey: QueryKeys.employees.payroll(id, filters),
    queryFn: () => employeeService.getEmployeePayroll(id, filters),
    enabled,
  });
};

// Get employee timesheet history
export const useEmployeeTimesheet = (
  id: number,
  filters?: EmployeeTimesheetFilters,
  enabled = true,
) => {
  return useQuery({
    queryKey: QueryKeys.employees.timesheet(
      id,
      filters as unknown as Parameters<typeof QueryKeys.employees.timesheet>[1]
    ),
    queryFn: () => employeeService.getEmployeeTimesheet(id, filters),
    enabled,
    retry: false,
  });
};

// Create employee
export const useCreateEmployee = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (data: CreateEmployeeData) =>
      employeeService.createEmployee(data),
    onSuccess: async (response) => {
      try {
        // Extract employee data from backend response
        const newEmployee = response.data!;

        if (!newEmployee) {
          console.error("No employee data in response:", response);
          throw new Error("No employee data received from server");
        }

        // Set the new employee in cache for detail views (optimistic UI)
        if (newEmployee.id) {
          queryClient.setQueryData(
            QueryKeys.employees.detail(newEmployee.id),
            newEmployee,
          );
        }

        invalidateEmployeeLists(queryClient);
        invalidateGlobalStats(queryClient);

        if (response.message) {
          showSuccessNotification(response.message);
        }

      } catch (error) {
        console.error("Error in onSuccess handler:", error);

        // Still invalidate queries to get fresh data even if cache update fails
        invalidateEmployeeLists(queryClient);
        invalidateGlobalStats(queryClient);

        // No fallback message - only show notification if response.message exists
      }
    },
    onError: (error, data) => {
      showErrorNotification(error);
    },
  });
};

// Update employee
export const useUpdateEmployee = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      id,
      data,
    }: {
      id: number;
      data: UpdateEmployeeData;
    }) => employeeService.updateEmployee(id, data),
    onSuccess: (response, { id }) => {
      const employeeData = response.data!;

      // Use server response to update caches directly
      updateItemInList(queryClient, QueryKeys.employees.list(), employeeData);

      // Update detail cache with server response
      queryClient.setQueryData(QueryKeys.employees.detail(id), employeeData);

      // Invalidate list queries to force refetch
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.lists() });

      // Invalidate the detail query to trigger a re-render
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.detail(id) });

      // Invalidate user queries — employee email is synced to the linked user account,
      // so the Users page must reflect the change (email shown in Người dùng detail panel)
      queryClient.invalidateQueries({ queryKey: QueryKeys.users.all });

      if (response.message) {
        showSuccessNotification(response.message);
      }

      return employeeData;
    },
    onError: (error) => {
      showErrorNotification(error);
    },
  });
};

// Delete employee
export const useDeleteEmployee = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: number) => employeeService.deleteEmployee(id),
    onSuccess: (response, deletedId) => {
      // Use server response to update caches directly
      removeItemFromList(queryClient, QueryKeys.employees.list(), deletedId);

      // Remove from detail cache completely
      queryClient.removeQueries({ queryKey: QueryKeys.employees.detail(deletedId) });

      // Update summary count
      updateSummaryCount(
        queryClient,
        QueryKeys.employees.summary(),
        "total_employees",
        -1,
      );

      // Invalidate list queries to force refetch
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.lists() });

      if (response.message) {
        showSuccessNotification(response.message);
      }
    },
    // Error handling is now done globally in React Query
  });
};

// Import employees from Excel
export const useImportEmployees = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      file,
      onProgress,
    }: {
      file: File;
      onProgress?: (progress: number) => void;
    }) => employeeService.importEmployees(file),
    onSuccess: (result) => {
      // Invalidate all employee queries
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.all });

      if (result.message) {
        showSuccessNotification(result.message);
      }
    },
    // Error handling is now done globally in React Query
  });
};

// Backfill missing employee mobile numbers from an .xlsx upload. The caller
// owns result display — no toast here so the modal can render the per-row
// summary itself.
export const useBackfillEmployeeMobiles = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      file,
      onProgress,
    }: {
      file: File;
      onProgress?: (progress: number) => void;
    }) => employeeService.backfillMobiles(file, onProgress),
    onSuccess: () => {
      // Mobile numbers changed — refresh all employee queries
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.all });
    },
    // Error handling is now done globally in React Query
  });
};

// Download the "NV chưa có SĐT" template the ImportMobilesModal pairs with
// its upload. Pure download — nothing to invalidate.
export const useExportMissingMobileTemplate = () => {
  return useMutation({
    mutationFn: () => employeeService.downloadMissingMobileTemplate(),
    // Error handling is now done globally in React Query
  });
};

// Export employees to Excel
export const useExportEmployees = () => {
  return useMutation({
    mutationFn: (filters?: EmployeeFilters) =>
      employeeService.exportEmployees(filters),
    onSuccess: (response) => {
      if (response.message) {
        showSuccessNotification(response.message);
      }
    },
    // Error handling is now done globally in React Query
  });
};

// Check for duplicate employees by typed identifiers (create-form guard).
// Debounce inputs at the call site; pass undefined for fields not yet filled.
export const useDuplicateCheck = (params: {
  cccd?: string;
  mobile?: string;
  email?: string;
}) => {
  const hasIdentifier = Boolean(params.cccd || params.mobile || params.email);

  return useQuery({
    queryKey: QueryKeys.employees.duplicateCheck(params),
    queryFn: () => employeeService.duplicateCheck(params),
    enabled: hasIdentifier,
    staleTime: 0,
    retry: false,
  });
};

// Partner self-service claim: add an employee from the global pool to the
// partner's managed list.
export const useRequestEmployeeAccess = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (employeeId: number) =>
      employeeService.requestEmployeeAccess(employeeId),
    onSuccess: (response) => {
      // Scoped list and global pool both change on claim
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.lists() });
      if (response.message) {
        showSuccessNotification(response.message);
      }
    },
    // Error handling is done globally in React Query
  });
};

/**
 * PAYSUB-90: claim every actively assigned employee of a project into
 * "Nhân viên của tôi" — instant self-grant, no approval step. PAYSUB-155:
 * the claim also changes which projects contribute rows to the view, so the
 * project list/summary/claim-pool caches (the /projects tabs and their
 * is_claimed flags) must re-resolve together with the employee lists.
 */
export const useClaimProjectEmployees = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (projectId: number) =>
      projectEmployeeService.claimProject(projectId),
    onSuccess: () => {
      // Scoped list and global pool both change on claim
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.lists() });
      // Everything under ['projects']: list/summary/claim-pool keys carry
      // the derived is_claimed / mine composition.
      queryClient.invalidateQueries({ queryKey: QueryKeys.projects.all });
    },
    // Error handling is done globally in React Query
  });
};

/**
 * PAYSUB-90: release every claimed employee of a project from
 * "Nhân viên của tôi" in one action. PAYSUB-155: same project-cache
 * invalidation as claim — the project leaves the mine composition.
 */
export const useReleaseProjectEmployees = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (projectId: number) =>
      projectEmployeeService.releaseProject(projectId),
    onSuccess: () => {
      // Scoped list and global pool both change on release
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.lists() });
      queryClient.invalidateQueries({ queryKey: QueryKeys.projects.all });
    },
    // Error handling is done globally in React Query
  });
};

// Get employee by CCCD
export const useEmployeeByCCCD = (cccd: string, enabled = true) => {
  return useQuery({
    queryKey: QueryKeys.employees.byCCCD(cccd),
    queryFn: () => employeeService.getEmployeeByCCCD(cccd),
    enabled: enabled && cccd.length > 0,
  });
};

// Change employee password (Admin/Partner only)
export const useChangeEmployeePassword = () => {
  return useMutation({
    mutationFn: (vars: { id: number; password: string }) =>
      employeeService.changeEmployeePassword(vars.id, { new_password: vars.password }),
    onSuccess: (response) => {
      if (response.message) {
        showSuccessNotification(response.message);
      }
    },
    // Error handling is now done globally in React Query
  });
};

// Get users who have access to an employee
export const useEmployeeUsers = (employeeId: number, enabled = true) => {
  return useQuery({
    queryKey: QueryKeys.employees.users(employeeId),
    queryFn: () => employeeService.getEmployeeUsers(employeeId),
    enabled,
  });
};

// Grant access to an employee
export const useGrantEmployeeAccess = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      employeeId,
      data,
    }: {
      employeeId: number;
      data: GrantEmployeeAccessData;
    }) => employeeService.grantEmployeeAccess(employeeId, data),
    onSuccess: (response, { employeeId }) => {
      // Invalidate the employee users list
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.users(employeeId) });

      if (response.message) {
        showSuccessNotification(response.message);
      }
    },
    // Error handling is now done globally in React Query
  });
};

// Revoke employee access from a user
export const useRevokeEmployeeAccess = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      employeeId,
      userId,
    }: {
      employeeId: number;
      userId: number;
    }) => employeeService.revokeEmployeeAccess(employeeId, userId),
    onSuccess: (response, { employeeId }) => {
      // Invalidate the employee users list
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.users(employeeId) });
      // Self-release changes list membership: scoped list, global pool and
      // summary counts must re-resolve once the claim row is gone.
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.lists() });
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.summary() });
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.detail(employeeId) });

      if (response.message) {
        showSuccessNotification(response.message);
      }
    },
    // Error handling is now done globally in React Query
  });
};

/**
 * Wide (pageSize 1000) working-employees lookup used by the timesheet
 * employee dropdown to resolve a selected employee id to its record.
 * NOTE: keeps the endpoint's pageSize-1000 request verbatim even though the
 * server caps pages at 100 — centralizing must not change behavior.
 */
export function useWorkingEmployeesForSelection(enabled: boolean) {
  return useQuery({
    queryKey: QueryKeys.employees.list({ page: 1, pageSize: 1000, status: 'working' }),
    queryFn: () => employeeService.getEmployees({
      page: 1,
      pageSize: 1000,
      status: 'working',
      sortBy: 'fullname',
      sortOrder: 'asc',
    }),
    enabled,
  });
}
