import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { employeeService } from "@/services/api/employee.service";
import { QueryKeys } from "@/lib/queryKeys";
import type { GrantEmployeeAccessData } from "@/types/api/employee.types";
import {
  showSuccessNotification,
} from "@/utils/error-handler";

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
      // Project rosters include the removed row: drop them so the next
      // roster fetch re-applies visibility (same coverage claim/release get).
      queryClient.invalidateQueries({ queryKey: QueryKeys.projects.all });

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
