import { useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { useEmployeeData } from "@/hooks/employees/useEmployeeData";
import type { UseEmployeeDataReturn } from "@/hooks/employees/useEmployeeData";
import { useEmployeeDataInfinite } from "@/hooks/employees/useEmployeeDataInfinite";
import type { UseEmployeeDataInfiniteReturn } from "@/hooks/employees/useEmployeeDataInfinite";
import type { EmployeeFilters } from "@/types/api/employee.types";

/** Fields the core adds on top of the selected data hook. */
interface EmployeesPageCoreExtras {
  currentFilters: EmployeeFilters;
  statusFilter: "working" | "unassigned" | undefined;
  month: string | undefined;
  projectId: number | undefined;
  sortBy: string | undefined;
  sortOrder: "asc" | "desc" | undefined;
  fromDate: string | undefined;
  toDate: string | undefined;
  activeFilterCount: number;
}

interface SharedCoreInput {
  updateFilters: (filters: Partial<EmployeeFilters>) => void;
  currentFilters: EmployeeFilters;
}

/**
 * Deep-link URL effects (`?action=add` → `modal=add_employee`, `?status` →
 * filter + param cleanup) plus the filter casts derived from `currentFilters`
 * — shared by both page modes.
 */
function useEmployeesPageShared(data: SharedCoreInput): EmployeesPageCoreExtras {
  const [searchParams, setSearchParams] = useSearchParams();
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
    currentFilters,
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

/**
 * Admin EmployeesPage cores (desktop + mobile shells): one per data mode so
 * only the matching data hook runs. Shells only lay this out.
 */
export function useEmployeesPageCorePaged(): UseEmployeeDataReturn &
  EmployeesPageCoreExtras {
  const data = useEmployeeData();
  return { ...data, ...useEmployeesPageShared(data) };
}

export function useEmployeesPageCoreInfinite(): UseEmployeeDataInfiniteReturn &
  EmployeesPageCoreExtras {
  const data = useEmployeeDataInfinite();
  return { ...data, ...useEmployeesPageShared(data) };
}
