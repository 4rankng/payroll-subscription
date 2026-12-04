/**
 * Shared cache-invalidation helpers built directly on queryClient.invalidateQueries
 * with registry keys (the single invalidation contract — no meta/registry indirection).
 */
import type { QueryClient } from '@tanstack/react-query';
import { QueryKeys } from '@/lib/queryKeys';

/** Every query scoped to one project. */
export function invalidateProjectContext(queryClient: QueryClient, projectId: number) {
  for (const key of [
    QueryKeys.projects.detail(projectId),
    QueryKeys.projects.employees(projectId),
    QueryKeys.projects.timesheets(projectId),
    QueryKeys.projects.payrates(projectId),
    QueryKeys.projects.financial(projectId),
    QueryKeys.projects.assignments(projectId),
    QueryKeys.projects.stats(projectId),
    QueryKeys.assignments.byProject(projectId),
    QueryKeys.assignments.projectStats(projectId),
    QueryKeys.payrates.byProject(projectId),
  ]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

/** Every query scoped to one employee. */
export function invalidateEmployeeContext(queryClient: QueryClient, employeeId: number) {
  for (const key of [
    QueryKeys.employees.detail(employeeId),
    QueryKeys.employees.projects(employeeId),
    QueryKeys.employees.timesheets(employeeId),
    QueryKeys.employees.assignments(employeeId),
    QueryKeys.employees.stats(employeeId),
    QueryKeys.employees.payrates(employeeId),
    QueryKeys.assignments.byEmployee(employeeId),
    QueryKeys.assignments.employeeStats(employeeId),
    QueryKeys.payrates.byEmployee(employeeId),
  ]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

/** Dashboard / aggregate summaries that embed counts. */
export function invalidateGlobalStats(queryClient: QueryClient) {
  for (const key of [
    QueryKeys.dashboard.all,
    QueryKeys.projects.summary(),
    QueryKeys.employees.summary(),
    QueryKeys.timesheets.summary(),
    QueryKeys.projects.partner.summary(),
  ]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

/** Employee table + dropdown feeds. */
export function invalidateEmployeeLists(queryClient: QueryClient) {
  for (const key of [
    QueryKeys.employees.lists(),
    QueryKeys.employees.search(),
    QueryKeys.employees.missingMobile(),
    QueryKeys.employees.duplicateMobiles(),
  ]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

/** Project table + selector feeds. */
export function invalidateProjectLists(queryClient: QueryClient) {
  for (const key of [
    QueryKeys.projects.lists(),
    QueryKeys.projects.search(),
    QueryKeys.projects.assignable(),
    QueryKeys.projects.partner.all(),
  ]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

/** Timesheet table + analytics feeds. */
export function invalidateTimesheetLists(queryClient: QueryClient) {
  for (const key of [QueryKeys.timesheets.lists(), QueryKeys.timesheets.analytics()]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

/** Assignment table + search feeds. */
export function invalidateAssignmentLists(queryClient: QueryClient) {
  for (const key of [QueryKeys.assignments.lists(), QueryKeys.assignments.search({})]) {
    void queryClient.invalidateQueries({ queryKey: key });
  }
}

interface TimesheetRelationContext {
  timesheetId?: number;
  employeeId?: number;
  projectId?: number;
  withDetail?: boolean;
  withEmployeeSummary?: boolean;
  withCurrentProjects?: boolean;
}

/** The employee/project sides a timesheet mutation must refresh. */
export function invalidateTimesheetRelations(
  queryClient: QueryClient,
  { timesheetId, employeeId, projectId, withDetail = false, withEmployeeSummary = false, withCurrentProjects = false }: TimesheetRelationContext,
) {
  invalidateTimesheetLists(queryClient);
  invalidateGlobalStats(queryClient);

  if (withDetail && timesheetId) {
    void queryClient.invalidateQueries({ queryKey: QueryKeys.timesheets.detail(timesheetId) });
  }

  if (employeeId) {
    void queryClient.invalidateQueries({ queryKey: QueryKeys.timesheets.byEmployee(employeeId) });
    if (withEmployeeSummary) {
      void queryClient.invalidateQueries({ queryKey: QueryKeys.timesheets.employeeSummary(employeeId) });
    }
    invalidateEmployeeContext(queryClient, employeeId);
    if (withCurrentProjects) {
      void queryClient.invalidateQueries({ queryKey: ['employees', employeeId, 'current-projects'] });
    }
  }

  if (projectId) {
    void queryClient.invalidateQueries({ queryKey: QueryKeys.timesheets.byProject(projectId) });
    invalidateProjectContext(queryClient, projectId);
  }
}
