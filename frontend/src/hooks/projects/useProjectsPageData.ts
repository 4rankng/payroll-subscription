import { useEffect, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { useProjects } from "@/hooks/api/useProjects";
import { useProjectFilters } from "@/hooks/projects/useProjectFilters";
import { useProjectModals } from "@/hooks/useModalNavigation";

interface UseProjectsPageDataOptions {
  pageSize: number;
}

/**
 * Shared orchestration for the admin ProjectsPage shells (desktop + mobile).
 * Owns filter state, the ?action=add → project_create modal effect, the
 * projects query, sort-change wiring and current-page derivation.
 */
export const useProjectsPageData = ({ pageSize }: UseProjectsPageDataOptions) => {
  const [searchParams, setSearchParams] = useSearchParams();

  const filterControls = useProjectFilters({
    initialFilters: {
      page: 1,
      pageSize,
    },
  });

  // Handle URL params from dashboard
  useEffect(() => {
    const action = searchParams.get("action");
    if (action === "add") {
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("action");
      newParams.set("modal", "project_create");
      setSearchParams(newParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const { data: response, isLoading, isError, isFetching, refetch } = useProjects(filterControls.apiFilters);
  const projects = response?.data || [];

  const handleSortChange = useCallback(
    (newSortBy: string, newSortOrder: "asc" | "desc") => {
      filterControls.setSortBy(newSortBy);
      filterControls.setSortOrder(newSortOrder);
    },
    [filterControls],
  );

  const { openCreateProject, openProjectDetails } = useProjectModals();

  const pagination = response?.pagination;
  const currentPage = pagination?.page ?? filterControls.page;
  const totalPages = pagination?.totalPages ?? 1;

  const activeFilterCount = filterControls.monthFilter ? 1 : 0;

  return {
    filterControls,
    response,
    pagination,
    projects,
    isLoading,
    isError,
    isFetching,
    refetch,
    handleSortChange,
    openCreateProject,
    openProjectDetails,
    currentPage,
    totalPages,
    activeFilterCount,
  };
};
