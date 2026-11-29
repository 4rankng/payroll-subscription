import { useMemo } from 'react';
import {
  FolderOpen,
  TrendingDown,
  Clock
} from 'lucide-react';
import { useProjectsSummary } from '@/hooks/api/useProjects';
import { formatBudgetDisplay } from '@/utils/projectHelpers';
import type { StatCardConfig } from '@/components/shared/SummaryStatsCards';

export const useProjectStatsConfig = () => {
  const { data: summary, isLoading, error } = useProjectsSummary();

  const statsConfig: StatCardConfig[] = useMemo(() => {
    if (!summary) return [];

    return [
      {
        title: 'Tổng dự án',
        value: summary.total_projects,
        icon: FolderOpen
      },
      {
        title: 'Tổng đã chi trả',
        value: formatBudgetDisplay(summary.total_payout_vnd),
        icon: TrendingDown
      },
      {
        title: 'Chờ chi trả',
        value: formatBudgetDisplay(summary.total_pending_payable_vnd),
        icon: Clock
      }
    ];
  }, [summary]);

  return {
    statsConfig,
    isLoading,
    error: !!error
  };
};