import { useQuery } from '@tanstack/react-query';
import { projectService } from '@/services/api/project.service';
import { canViewProjects } from '@/lib/permissions';

const QUERY_KEYS = {
  partnerSummary: ['projects', 'partner-summary'] as const,
};

/**
 * Partner project summary — the strip above the partner /projects list.
 * scope "mine" (PAYSUB-155, quanly-only) counts the "Dự án của tôi"
 * composition set so the numbers match the active tab; the default counts
 * the same accessible set the scoped list shows.
 */
export const usePartnerProjectSummary = (scope?: "mine" | "global") => {
  // Mirror the useProjects gate (projects:view). Owner ruling 29/11
  // (PAYSUB-133): ketoan is whole-company read scope — the summary counts
  // the same rows its project list shows.
  const hasPermission = canViewProjects();

  return useQuery({
    queryKey: scope ? [...QUERY_KEYS.partnerSummary, scope] : QUERY_KEYS.partnerSummary,
    queryFn: () => projectService.getPartnerSummary(scope),
    enabled: hasPermission,
    retry: false, // Don't retry permission errors
    refetchOnWindowFocus: false,
  });
};
