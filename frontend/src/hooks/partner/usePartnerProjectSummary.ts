import { useQuery } from '@tanstack/react-query';
import { projectService } from '@/services/api/project.service';
import { canViewProjects } from '@/lib/permissions';

const QUERY_KEYS = {
  partnerSummary: ['projects', 'partner-summary'] as const,
};

export const usePartnerProjectSummary = () => {
  // Mirror the useProjects gate (projects:view). Owner ruling 29/11
  // (PAYSUB-133): ketoan is whole-company read scope — the summary counts
  // the same rows its project list shows.
  const hasPermission = canViewProjects();

  return useQuery({
    queryKey: QUERY_KEYS.partnerSummary,
    queryFn: () => projectService.getPartnerSummary(),
    enabled: hasPermission,
    retry: false, // Don't retry permission errors
    refetchOnWindowFocus: false,
  });
};