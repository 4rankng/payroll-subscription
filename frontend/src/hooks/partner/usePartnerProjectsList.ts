import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useProjects } from "@/hooks/api/useProjects";
import { useClaimProjectEmployees, useReleaseProjectEmployees } from "@/hooks/api/useEmployees";
import { useProjectFilters } from "@/hooks/projects/useProjectFilters";
import { useProjectModals } from "@/hooks/useModalNavigation";
import { usePartnerProjectSummary } from "@/hooks/partner/usePartnerProjectSummary";
import { authManager } from "@/lib/auth";
import { canPartnerManageProject } from "@/lib/permissions";
import type { Project } from "@/types/api/project.types";

export type ProjectScope = "mine" | "global";

// PAYSUB-155: quanly-only list scope — "Dự án của tôi" (employee-view
// composition, default) vs "Tất cả" (whole claim pool).
export const SCOPE_OPTIONS: Array<{ key: ProjectScope; label: string }> = [
  { key: "mine", label: "Dự án của tôi" },
  { key: "global", label: "Tất cả" },
];

/**
 * Shared partner ProjectsPage core (desktop + mobile shells). Owns the
 * quanly-scope composition ("mine" vs "global" tabs), the filtered project
 * query + summary, and the claim/release orchestration (Thêm/Gỡ, including
 * the release confirm target). Shells only lay this out.
 */
export function usePartnerProjectsList(pageSize: number) {
  const navigate = useNavigate();
  const isQuanly = authManager.getUserRole() === "quanly";
  const [scope, setScope] = useState<ProjectScope>("mine");

  const filterControls = useProjectFilters({
    initialFilters: { page: 1, pageSize },
  });

  const { data: response, isLoading, isError, isFetching, refetch } = useProjects(
    isQuanly ? { ...filterControls.apiFilters, scope } : filterControls.apiFilters,
  );
  const { data: summary, isLoading: summaryLoading } = usePartnerProjectSummary(isQuanly ? scope : undefined);

  const { openCreateProject, openPartnerProjectDetails } = useProjectModals();

  // PAYSUB-155: Thêm pulls the project's team into "Nhân viên của tôi"
  // instantly; Gỡ releases it after confirm. The shared hooks invalidate the
  // employee view caches and everything under ['projects'] (list, summary,
  // claim pool — the tabs' is_claimed flags).
  const claimProject = useClaimProjectEmployees();
  const releaseProject = useReleaseProjectEmployees();
  const [releaseTarget, setReleaseTarget] = useState<Project | null>(null);
  const claimPendingId = claimProject.isPending && typeof claimProject.variables === "number"
    ? claimProject.variables
    : null;

  const handleToggleClaim = useCallback(
    (project: Project) => {
      if (project.is_claimed === true) {
        setReleaseTarget(project);
        return;
      }
      claimProject.mutate(project.id);
    },
    [claimProject],
  );

  const projects = response?.data || [];
  const pagination = response?.pagination;

  // PAYSUB-155: rows without an access path (can_open=false) must not
  // navigate — the detail sheet (and the bảng công route behind it) 403s.
  const handleProjectClick = useCallback(
    (project: Project) => {
      if (project.can_open === false) return;
      openPartnerProjectDetails(project.id.toString());
    },
    [openPartnerProjectDetails],
  );

  const handleTimesheet = useCallback(
    (project: Project) => {
      if (project.can_open === false) return;
      navigate(`/timesheet?project=${project.id}`);
    },
    [navigate],
  );

  return {
    // scope composition
    isQuanly,
    scope,
    setScope,
    // query
    filterControls,
    projects,
    pagination,
    totalPages: pagination?.totalPages ?? 1,
    currentPage: pagination?.page ?? 1,
    isLoading,
    isError,
    isFetching,
    refetch,
    summary,
    summaryLoading,
    // claim / release
    claimProject,
    releaseProject,
    releaseTarget,
    setReleaseTarget,
    claimPendingId,
    handleToggleClaim,
    // navigation + modals
    handleProjectClick,
    handleTimesheet,
    openCreateProject,
    // capability gate: quanly (and admin) only — read-only partner roles
    // must never see a create button that would 403.
    canCreateProject: canPartnerManageProject(),
  };
}
