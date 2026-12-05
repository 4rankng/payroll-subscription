import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useEmployeeData } from "@/hooks/employees/useEmployeeData";
import { useEmployeeDataInfinite } from "@/hooks/employees/useEmployeeDataInfinite";
import type { EmployeeFilters } from "@/types/api/employee.types";

export type EmployeesPageMode = "paged" | "infinite";

/**
 * Shared admin EmployeesPage core (desktop + mobile shells). Owns the list
 * data hook selection, the deep-link URL effects (`?action=add` →
 * `modal=add_employee`, `?status` → filter + param cleanup) and the filter
 * casts derived from `currentFilters`. Shells only lay this out.
 */
export function useEmployeesPageCore(mode: EmployeesPageMode = "paged") {
  const [searchParams, setSearchParams] = useSearchParams();

  const data =
    mode === "infinite" ? useEmployeeDataInfinite() : useEmployeeData();
  const { updateFilters, currentFilters } = data;

  useEffect(() => {
    const action = searchParams.get("action");
    const status = searchParams.get("status") as
      | "working"
      | "unassigned"
      | null;

    const nextParams = new URLSearchParams(searchParams);
    let paramsChanged = false;

    if (action === "add") {
      nextParams.delete("action");
      nextParams.set("modal", "add_employee");
      paramsChanged = true;
    }

    if (status) {
      updateFilters({ status });
      nextParams.delete("status");
      paramsChanged = true;
    }

    if (paramsChanged) {
      setSearchParams(nextParams, { replace: true });
    }
  }, [searchParams, updateFilters, setSearchParams]);

  const statusFilter = currentFilters.status as
    | "working"
    | "unassigned"
    | undefined;
  const month = currentFilters.month as string | undefined;
  const projectId = currentFilters.projectId as number | undefined;
  const sortBy = currentFilters.sortBy as string | undefined;
  const sortOrder = currentFilters.sortOrder as "asc" | "desc" | undefined;
  const fromDate = currentFilters.fromDate as string | undefined;
  const toDate = currentFilters.toDate as string | undefined;

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (statusFilter) count++;
    if (month) count++;
    if (projectId) count++;
    if (fromDate) count++;
    if (toDate) count++;
    return count;
  }, [statusFilter, month, projectId, fromDate, toDate]);

  return {
    ...data,
    currentFilters: currentFilters as EmployeeFilters,
    statusFilter,
    month,
    projectId,
    sortBy,
    sortOrder,
    fromDate,
    toDate,
    activeFilterCount,
  };
}
