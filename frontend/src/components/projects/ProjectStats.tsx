import { useMemo } from "react";
import { GroupedStatCard } from "@/components/shared/GroupedStatCard";
import { useProjectsSummary } from "@/hooks/api/useProjects";
import { formatBudgetDisplay } from "@/utils/projectHelpers";
import { Briefcase } from "lucide-react";

export const ProjectStats = () => {
  const { data: summary, isLoading } = useProjectsSummary();

  const stats = useMemo(() => {
    if (!summary) return [];
    return [
      { label: "Tổng dự án", value: summary.total_projects },
      { label: "Tổng đã chi", value: formatBudgetDisplay(summary.total_payout_vnd) },
      { label: "Chờ chi", value: formatBudgetDisplay(summary.total_pending_payable_vnd) },
    ];
  }, [summary]);

  return (
    <GroupedStatCard
      title="Dự án"
      icon={Briefcase}
      stats={stats}
      isLoading={isLoading}
    />
  );
};
