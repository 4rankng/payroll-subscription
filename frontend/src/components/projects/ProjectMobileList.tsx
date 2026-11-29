import React from 'react';
import { ChevronRight, Users } from 'lucide-react';
import type { Project } from '@/types/api/project.types';
import { Badge } from '@/components/ui/badge';
import { ProjectStatusBadge } from '@/components/projects/ProjectStatusBadge';
import { EmptyState } from '@/components/shared/EmptyState';

interface ProjectMobileListProps {
  projects: Project[];
  onRowClick?: (project: Project) => void;
  onTimesheet?: (project: Project) => void;
  emptyState?: React.ReactNode;
}

const ProjectCard = React.memo(function ProjectCard({
  project,
  onRowClick,
  onTimesheet,
}: {
  project: Project;
  onRowClick?: (project: Project) => void;
  onTimesheet?: (project: Project) => void;
}) {
  return (
    <div
      className="console-panel flex items-center gap-1 p-2.5 transition-colors"
    >
      <button
        type="button"
        onClick={() => onRowClick?.(project)}
        aria-label={`Xem chi tiết dự án ${project.name}`}
        className="min-h-11 min-w-0 flex-1 text-left touch-manipulation active:bg-muted/40"
      >
        {/* Line 1: name + status badge */}
        <div className="flex items-start justify-between gap-2">
          <span className="min-w-0 break-words text-sm font-semibold leading-snug line-clamp-2">
            {project.name}
          </span>
          <ProjectStatusBadge status={project.status} className="shrink-0 text-xs h-5 px-1.5" />
        </div>

        {/* Line 2: code · employee badges */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 mt-0.5">
          {project.code && (
            <>
              <span className="min-w-0 truncate text-xs font-mono text-muted-foreground">{project.code}</span>
              <span className="text-muted-foreground shrink-0">·</span>
            </>
          )}
          <Users className="h-3 w-3 text-muted-foreground shrink-0" />
          <Badge className="font-semibold bg-utility-success-50 text-fg-success-primary border-utility-success-200 border text-xs h-4 px-1 shrink-0">
            {project.employee_count || 0}
          </Badge>
          {(project.weekly_salary_employee_count ?? 0) > 0 && (
            <Badge className="font-semibold bg-utility-blue-50 text-utility-blue-700 border-border border text-xs h-4 px-1 shrink-0">
              {project.weekly_salary_employee_count}T
            </Badge>
          )}
          {(project.monthly_salary_employee_count ?? 0) > 0 && (
            <Badge className="font-semibold bg-utility-success-50 text-fg-success-primary border-utility-success-200 border text-xs h-4 px-1 shrink-0">
              {project.monthly_salary_employee_count}M
            </Badge>
          )}
        </div>
      </button>
      {onTimesheet && (
        /* PAYSUB-60: the Bảng công route survives as a right-edge chevron
           (same affordance as the timesheet rows) instead of a full-width
           button, so the card stays a compact two-line row. */
        <button
          type="button"
          aria-label={`Mở bảng công dự án ${project.name}`}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground touch-manipulation hover:bg-muted hover:text-foreground"
          onClick={() => onTimesheet(project)}
        >
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
});

export function ProjectMobileList({
  projects,
  onRowClick,
  onTimesheet,
  emptyState,
}: ProjectMobileListProps) {
  if (projects.length === 0) {
    return (
      <div>
        {emptyState || (
          <EmptyState title="Không tìm thấy dự án nào" description="Không có dữ liệu để hiển thị." />
        )}
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-2">
      {projects.map((project) => (
        <ProjectCard
          key={project.id}
          project={project}
          onRowClick={onRowClick}
          onTimesheet={onTimesheet}
        />
      ))}
    </div>
  );
}
