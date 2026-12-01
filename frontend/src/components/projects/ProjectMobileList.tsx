import React from 'react';
import { ChevronRight, Minus, Plus, Users } from 'lucide-react';
import type { Project } from '@/types/api/project.types';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/shared/EmptyState';
import { formatInt } from '@/utils/formatters';
import { cn } from '@/lib/utils';

interface ProjectMobileListProps {
  projects: Project[];
  onRowClick?: (project: Project) => void;
  onTimesheet?: (project: Project) => void;
  emptyState?: React.ReactNode;
  // PAYSUB-155 (quanly only): per-row "Thêm/Gỡ" toggle — pulls the project's
  // team into / out of "Nhân viên của tôi" without navigation.
  onToggleClaim?: (project: Project) => void;
  claimPendingId?: number | null;
}

const ProjectCard = React.memo(function ProjectCard({
  project,
  onRowClick,
  onTimesheet,
  onToggleClaim,
  claimPendingId,
}: {
  project: Project;
  onRowClick?: (project: Project) => void;
  onTimesheet?: (project: Project) => void;
  onToggleClaim?: (project: Project) => void;
  claimPendingId?: number | null;
}) {
  return (
    <div
      className="console-panel flex items-center gap-1 p-2.5 transition-colors"
    >
      <button
        type="button"
        onClick={() => onRowClick?.(project)}
        aria-label={`Xem chi tiết dự án ${project.name}`}
        className="min-h-8 min-w-0 flex-1 text-left touch-manipulation active:bg-muted/40"
      >
        {/* Line 1: name */}
        <div className="flex items-start justify-between gap-2">
          {/* 12px dense value (PAYSUB-131): wraps instead of clamping so long
              project names are never hard-clipped at 320px. */}
          <span className="min-w-0 break-words text-xs font-semibold leading-snug">
            {project.name}
          </span>
        </div>

        {/* Line 2: code · employee badges */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 mt-0.5">
          {project.code && (
            <>
              <span title={project.code} className="min-w-0 truncate text-[11px] font-mono text-muted-foreground">{project.code}</span>
              <span className="text-muted-foreground shrink-0">·</span>
            </>
          )}
          <Users className="h-3 w-3 text-muted-foreground shrink-0" />
          <Badge className="font-semibold bg-utility-success-50 text-fg-success-primary border-utility-success-200 border text-[11px] h-4 px-1 shrink-0">
            {formatInt(project.employee_count || 0)}
          </Badge>
          {(project.weekly_salary_employee_count ?? 0) > 0 && (
            <Badge className="font-semibold bg-utility-blue-50 text-utility-blue-700 border-border border text-[11px] h-4 px-1 shrink-0">
              {formatInt(project.weekly_salary_employee_count)}T
            </Badge>
          )}
          {(project.monthly_salary_employee_count ?? 0) > 0 && (
            <Badge className="font-semibold bg-utility-success-50 text-fg-success-primary border-utility-success-200 border text-[11px] h-4 px-1 shrink-0">
              {formatInt(project.monthly_salary_employee_count)}M
            </Badge>
          )}
        </div>
      </button>
      {onToggleClaim && (
        /* PAYSUB-155: "Thêm/Gỡ" — Thêm pulls the whole team into "Nhân viên
           của tôi" instantly (no approval); Gỡ opens the confirm dialog in
           the page. */
        <button
          type="button"
          disabled={claimPendingId === project.id}
          aria-label={
            project.is_claimed
              ? `Gỡ dự án ${project.name} khỏi danh sách của tôi`
              : `Thêm dự án ${project.name} vào danh sách của tôi`
          }
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg touch-manipulation disabled:cursor-not-allowed disabled:opacity-50',
            project.is_claimed
              ? 'text-destructive hover:bg-destructive/10'
              : 'text-primary hover:bg-primary/10',
          )}
          onClick={() => onToggleClaim(project)}
        >
          {project.is_claimed ? <Minus className="h-4 w-4" aria-hidden="true" /> : <Plus className="h-4 w-4" aria-hidden="true" />}
        </button>
      )}
      {onTimesheet && project.can_open !== false && (
        /* PAYSUB-60: the Bảng công route survives as a right-edge chevron
           (same affordance as the timesheet rows) instead of a full-width
           button, so the card stays a compact two-line row. PAYSUB-155:
           rows without an access path (can_open=false) hide the chevron —
           the route would 403. */
        <button
          type="button"
          aria-label={`Mở bảng công dự án ${project.name}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground touch-manipulation hover:bg-muted hover:text-foreground"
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
  onToggleClaim,
  claimPendingId,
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
          onToggleClaim={onToggleClaim}
          claimPendingId={claimPendingId}
        />
      ))}
    </div>
  );
}
