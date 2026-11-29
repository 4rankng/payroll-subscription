import { useQuery } from "@tanstack/react-query";

import { projectService } from "@/services/api/project.service";
import { authManager } from "@/lib/auth";
import { QueryKeys } from "@/lib/queryKeys";
import { REFERENCE_DATA_STALE_TIME_MS } from "@/lib/cache/queryCacheTimes";

/**
 * PAYSUB-134: the "+ Thêm dự án" claim pool — every project whose team can be
 * composed into "Nhân viên của tôi". Partner-only scope=global mirrors
 * GET /employees?scope=global: the claim API accepts any project, so the
 * picker must offer the same set the API accepts. The scoped
 * useAssignableProjects list stays the project filter's source — this hook is
 * only the view-composition pool.
 */
export const useProjectClaimPool = () => {
  const userRole = authManager.getUserRole();
  // Claim/release are quanly self-service (the backend rejects other roles).
  const hasPermission = userRole === "quanly";

  return useQuery({
    queryKey: [...QueryKeys.projects.all, "claim-pool"],
    queryFn: () => projectService.getProjects({ pageSize: 100, scope: "global" }),
    enabled: hasPermission,
    retry: false,
    staleTime: REFERENCE_DATA_STALE_TIME_MS,
  });
};
