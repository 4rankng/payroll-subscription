import { useMutation, useQueryClient } from "@tanstack/react-query";
import { employeeService } from "@/services/api/employee.service";
import { projectEmployeeService } from "@/services/api/project-employee.service";
import { QueryKeys } from "@/lib/queryKeys";
import {
  showSuccessNotification,
} from "@/utils/error-handler";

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
