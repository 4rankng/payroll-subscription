import { useCallback, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { LayoutGrid, Minus, Plus, Table2 } from 'lucide-react';
import {
  ArrowRight,
  Building01,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Users01,
  XClose,
} from '@untitledui/icons';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/shared/PageHeader';
import { SearchBar } from '@/components/shared/SearchBar';
import { EmptyState } from '@/components/shared/EmptyState';
import { ErrorState } from "@/components/ui/error-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useProjects } from '@/hooks/api/useProjects';
import { useClaimProjectEmployees, useReleaseProjectEmployees } from '@/hooks/api/useEmployees';
import { useProjectFilters } from '@/hooks/projects/useProjectFilters';
import { useProjectModals } from '@/hooks/useModalNavigation';
import { usePartnerProjectSummary } from '@/hooks/partner/usePartnerProjectSummary';
import { authManager } from '@/lib/auth';
import type { Project } from '@/types/api/project.types';
import { canPartnerManageProject } from '@/lib/permissions';
import { cn } from '@/lib/utils';

// Quanly-only list composition (PAYSUB-155): "mine" = projects contributing
// rows to "Nhân viên của tôi" (default), "global" = the whole project table
// (the claim pool). Other partner roles keep the single scoped list.
type ProjectScope = 'mine' | 'global';

// ─── Project avatar (color identity) ───────────────────────────────────────
// Restrained project identities: distinct enough to scan, cohesive enough to
// remain part of the TingTing partner workspace.
const AVATAR_GRADIENTS = [
  'from-primary to-primary/70',
  'from-primary/80 to-primary/50',
  'from-primary to-primary/60',
  'from-muted-foreground to-muted-foreground/70',
];

function hashToGradient(input: string): string {
  let h = 0;
  for (let i = 0; i < input.length; i++) h = (h * 31 + input.charCodeAt(i)) >>> 0;
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

function projectInitials(project: Project): string {
  // Prefer the first word of the project name if it looks like a short acronym
  // (e.g. "EPE KCN Vsip" → "EPE", "PQC Nam Định" → "PQC"). This is more
  // distinguishing than `code` since codes often share prefixes
  // (EX003, EX004 → both render "EX0" which is visually indistinct).
  const words = project.name.trim().split(/\s+/).filter(Boolean);
  if (words.length > 0) {
    const first = words[0];
    if (first.length <= 4) return first.toUpperCase();
    if (words.length >= 2) return (first[0] + words[words.length - 1][0]).toUpperCase();
    return first.slice(0, 3).toUpperCase();
  }
  if (project.code) return project.code.slice(0, 3).toUpperCase();
  return '?';
}

function ProjectAvatar({ project, size = 'md' }: { project: Project; size?: 'sm' | 'md' }) {
  const gradient = hashToGradient(project.code || project.name);
  const initials = projectInitials(project);
  return (
    <div
      className={cn(
        'flex items-center justify-center rounded-2xl font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_4px_12px_-4px_rgba(15,15,30,0.18)] shrink-0',
        'bg-gradient-to-br',
        gradient,
        size === 'md' && 'h-12 w-12 text-[13px] tracking-tight',
        size === 'sm' && 'h-9 w-9 text-xs tracking-tight',
      )}
    >
      {initials}
    </div>
  );
}

// ─── Claim toggle (PAYSUB-155) ─────────────────────────────────────────────
// "Thêm" pulls the project's whole team into "Nhân viên của tôi" instantly
// (no approval); "Gỡ" releases it after confirm. quanly-only — rendered only
// when onToggleClaim is provided.
function ClaimToggleButton({
  project,
  onToggleClaim,
  pending,
}: {
  project: Project;
  onToggleClaim: (project: Project) => void;
  pending: boolean;
}) {
  const claimed = project.is_claimed === true;
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={
        claimed
          ? `Gỡ dự án ${project.name} khỏi danh sách của tôi`
          : `Thêm dự án ${project.name} vào danh sách của tôi`
      }
      onClick={(e) => {
        e.stopPropagation();
        onToggleClaim(project);
      }}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold outline-brand transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
        claimed
          ? 'bg-destructive/8 text-destructive hover:bg-destructive hover:text-destructive-foreground'
          : 'bg-primary/8 text-primary hover:bg-primary hover:text-primary-foreground',
      )}
    >
      {claimed ? <Minus className="h-3.5 w-3.5" aria-hidden="true" /> : <Plus className="h-3.5 w-3.5" aria-hidden="true" />}
      {claimed ? 'Gỡ' : 'Thêm'}
    </button>
  );
}

// ─── Scope tabs (PAYSUB-155) ────────────────────────────────────────────────
const SCOPE_OPTIONS: Array<{ key: ProjectScope; label: string }> = [
  { key: 'mine', label: 'Dự án của tôi' },
  { key: 'global', label: 'Tất cả' },
];

function ScopeTabs({
  scope,
  onChange,
}: {
  scope: ProjectScope;
  onChange: (scope: ProjectScope) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Phạm vi danh sách dự án"
      className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-lg border border-border/60 bg-muted/40 p-0.5"
    >
      {SCOPE_OPTIONS.map((option) => {
        const active = scope === option.key;
        return (
          <button
            key={option.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.key)}
            className={cn(
              'inline-flex h-7 items-center rounded-md px-2.5 text-xs font-semibold transition-colors outline-brand focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2',
              active ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

// ─── Project card ──────────────────────────────────────────────────────────
function ProjectCard({
  project,
  onOpen,
  onTimesheet,
  onToggleClaim,
  claimPendingId,
}: {
  project: Project;
  onOpen: () => void;
  onTimesheet: () => void;
  onToggleClaim?: (project: Project) => void;
  claimPendingId?: number | null;
}) {
  // The whole card body is one semantic interactive element that
  // opens ?modal=project_details&id=<projectId>. Nested action buttons stop
  // propagation; the keydown guard ignores events from inside them.
  const handleCardKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen();
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Xem chi tiết dự án ${project.name}`}
      onClick={onOpen}
      onKeyDown={handleCardKeyDown}
      className={cn(
        'group relative w-full overflow-hidden rounded-2xl border border-border/70 bg-card cursor-pointer outline-none',
        'shadow-[0_1px_2px_-1px_rgba(15,15,30,0.06),0_8px_18px_-16px_rgba(15,15,30,0.18)]',
        'hover:border-emerald-500/60 hover:shadow-sm',
        'focus-visible:ring-2 focus-visible:ring-emerald-600',
        'transition',
      )}
    >
      <div className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-primary via-primary/65 to-primary/30" />
      <div className="p-4 pl-5 md:p-5 md:pl-6">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-3">
            <ProjectAvatar project={project} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {project.code && <span className="font-mono text-xs font-semibold tracking-wide text-muted-foreground">{project.code}</span>}
              </div>
              <h3 title={project.name} className="mt-2 truncate text-[15px] font-bold leading-snug tracking-tight text-foreground">
                {project.name}
              </h3>
            </div>
          </div>
          <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-primary" aria-hidden="true" />
        </div>

        <div className="mt-4 border-y border-border/55 py-3">
          <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
            <Building01 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate font-medium text-foreground/85">{project.client_name || 'Chưa cập nhật khách hàng'}</span>
          </div>
          {project.description && <p className="mt-2 line-clamp-1 text-xs text-muted-foreground">{project.description}</p>}
        </div>

        <div className="mt-3 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Users01 className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-bold tabular-nums text-foreground">{project.employee_count}</span>
              nhân sự
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onToggleClaim && (
              <ClaimToggleButton
                project={project}
                onToggleClaim={onToggleClaim}
                pending={claimPendingId === project.id}
              />
            )}
            {/* PAYSUB-155: rows without an access path (can_open=false) only
                offer Thêm/Gỡ — opening detail/bảng công would 403. */}
            {project.can_open !== false && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTimesheet();
                }}
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-primary/8 px-2.5 text-xs font-bold text-primary outline-brand transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 md:min-h-8"
              >
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                Bảng công
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Dense table view ─────────────────────────────────────────────────────────
const TABLE_TH_CLASS =
  'h-9 px-3 text-[11px] font-semibold leading-[1.35] tracking-[0.03em] text-muted-foreground whitespace-nowrap';

function ProjectTable({
  projects,
  onOpen,
  onTimesheet,
  onToggleClaim,
  claimPendingId,
}: {
  projects: Project[];
  onOpen: (project: Project) => void;
  onTimesheet: (project: Project) => void;
  onToggleClaim?: (project: Project) => void;
  claimPendingId?: number | null;
}) {
  return (
    <div className="rounded-xl border border-border/70 bg-card shadow-xs overflow-hidden">
      {/* Internal vertical scroll keeps the sticky header usable on long
          lists; horizontal scroll preserves the dense column layout. */}
      <div className="max-h-[65dvh] overflow-auto">
        <table className="w-full min-w-[680px] border-collapse text-left">
          <thead className="sticky top-0 z-20">
            <tr className="border-b border-border bg-slate-50">
              <th className={cn(TABLE_TH_CLASS, 'min-w-[200px]')}>Tên dự án</th>
              <th className={cn(TABLE_TH_CLASS, 'text-right')}>Nhân sự</th>
              <th className={cn(TABLE_TH_CLASS, 'text-right')}>Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/50">
            {projects.map((project) => {
              return (
                <tr
                  key={project.id}
                  onClick={() => onOpen(project)}
                  className="cursor-pointer transition-colors hover:bg-muted/40"
                >
                  <td className="min-w-[200px] max-w-[280px] px-3 py-2 align-middle">
                    <button
                      type="button"
                      aria-label={`Xem chi tiết dự án ${project.name}`}
                      title={project.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(project);
                      }}
                      className="block max-w-full truncate text-left text-[12px] font-semibold text-foreground outline-brand transition-colors hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
                    >
                      {project.name}
                    </button>
                    {project.client_name && (
                      <p title={project.client_name} className="truncate text-[11px] text-muted-foreground">
                        {project.client_name}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right text-[12px] tabular-nums text-foreground align-middle">
                    {project.employee_count}
                  </td>
                  <td className="px-3 py-2 text-right align-middle">
                    <div className="flex items-center justify-end gap-1.5">
                      {onToggleClaim && (
                        <ClaimToggleButton
                          project={project}
                          onToggleClaim={onToggleClaim}
                          pending={claimPendingId === project.id}
                        />
                      )}
                      {/* PAYSUB-155: rows without an access path (can_open=
                          false) only offer Thêm/Gỡ — navigating to detail or
                          bảng công would 403. */}
                      {project.can_open !== false && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTimesheet(project);
                          }}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-primary/8 px-2.5 text-[11px] font-semibold text-primary outline-brand transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
                        >
                          <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                          Bảng công
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── View toggle ─────────────────────────────────────────────────────────────
const VIEW_OPTIONS: Array<{ key: 'table' | 'cards'; label: string; icon: typeof Table2 }> = [
  { key: 'table', label: 'Bảng', icon: Table2 },
  { key: 'cards', label: 'Thẻ', icon: LayoutGrid },
];

function ViewToggle({
  view,
  onChange,
}: {
  view: 'table' | 'cards';
  onChange: (view: 'table' | 'cards') => void;
}) {
  return (
    <div
      role="group"
      aria-label="Chế độ hiển thị"
      className="inline-flex h-8 shrink-0 items-center gap-0.5 rounded-lg border border-border/60 bg-muted/40 p-0.5"
    >
      {VIEW_OPTIONS.map((option) => {
        const active = view === option.key;
        return (
          <button
            key={option.key}
            type="button"
            onClick={() => onChange(option.key)}
            aria-pressed={active}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-semibold transition-colors outline-brand focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2',
              active ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <option.icon className="h-3.5 w-3.5" aria-hidden="true" />
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────
const ProjectsPage = () => {
  const navigate = useNavigate();
  const filterControls = useProjectFilters({
    initialFilters: { page: 1, pageSize: 50 },
  });
  // PAYSUB-155: quanly composes the list per tab — "Dự án của tôi" (the
  // employee-view composition, default) vs "Tất cả" (the whole claim pool).
  // Other partner roles keep the single scoped list, no tabs.
  const isQuanly = authManager.getUserRole() === 'quanly';
  const [scope, setScope] = useState<ProjectScope>('mine');
  const { data: response, isLoading, isError, isFetching, refetch } = useProjects(
    isQuanly ? { ...filterControls.apiFilters, scope } : filterControls.apiFilters,
  );
  const { data: summary } = usePartnerProjectSummary(isQuanly ? scope : undefined);
  const { openCreateProject, openPartnerProjectDetails } = useProjectModals();

  // PAYSUB-155: Thêm pulls the project's team into "Nhân viên của tôi"
  // instantly; Gỡ releases it after confirm. The shared hooks invalidate the
  // employee view caches and everything under ['projects'] (list, summary,
  // claim pool — the tabs' is_claimed flags).
  const claimProject = useClaimProjectEmployees();
  const releaseProject = useReleaseProjectEmployees();
  const [releaseTarget, setReleaseTarget] = useState<Project | null>(null);
  const claimPendingId = claimProject.isPending && typeof claimProject.variables === 'number'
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

  // View mode defaults to the dense table for large datasets; the
  // explicit choice persists in component state (no router changes).
  const [viewMode, setViewMode] = useState<'table' | 'cards' | null>(null);

  const projects = response?.data || [];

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

  const pagination = response?.pagination;
  const totalPages = pagination?.totalPages ?? 1;
  const currentPage = pagination?.page ?? 1;
  const totalProjectCount = summary?.total_projects ?? pagination?.totalRecords ?? 0;
  const activeView = viewMode ?? (totalProjectCount > 12 ? 'table' : 'cards');
  // Write capability gate: quanly (and admin) only — read-only partner roles
  // must never see a create button that would 403.
  const canCreateProject = canPartnerManageProject();

  return (
    <div className="min-h-full bg-[radial-gradient(circle_at_top_right,rgba(8,120,62,0.10),transparent_31rem)] px-4 py-5 lg:px-8 lg:py-7">
      <div className="mx-auto max-w-[1480px] space-y-5">
        <div className="rounded-xl border border-input bg-card p-5 shadow-xs md:p-6">
          <PageHeader
            title="Dự án"
            description="Quản lý và theo dõi các dự án được phân quyền"
            actions={canCreateProject ? [
              {
                label: 'Tạo dự án',
                onClick: () => openCreateProject(),
                icon: Plus,
                variant: 'default' as const,
              },
            ] : []}
          />
        </div>

      {/* ── UNIFIED TOOLBAR ── */}
      <div className="rounded-xl border border-input bg-card p-3 shadow-xs">
        <div className="flex items-center gap-2.5 flex-wrap">
          {/* PAYSUB-155: quanly-only list scope — "Dự án của tôi | Tất cả" */}
          {isQuanly && <ScopeTabs scope={scope} onChange={setScope} />}

          {/* View toggle: dense table vs. card grid */}
          <ViewToggle view={activeView} onChange={setViewMode} />

          {/* Search — shared SearchBar primitive (matches D3 Employees) */}
          <SearchBar
            searchTerm={filterControls.searchTerm}
            onSearchChange={filterControls.setSearchTerm}
            placeholder="Tìm tên dự án, mã, khách hàng…"
            className="h-10 min-w-[260px] flex-1 rounded-xl bg-muted/45 text-[12.5px]"
          />

          {filterControls.hasFilters && (
            <button
              type="button"
              onClick={filterControls.clearFilters}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-muted-foreground outline-brand transition-colors hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
            >
              <XClose className="h-3.5 w-3.5" aria-hidden="true" />
              Xóa lọc
            </button>
          )}
        </div>
      </div>

      {/* ── PROJECT LIST (dense table or card grid) ── */}
      {isLoading ? (
        activeView === 'table' ? (
          <div className="rounded-xl border border-border/70 bg-card shadow-xs overflow-hidden">
            {Array.from({ length: 12 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full rounded-none border-b border-border/40 bg-muted/30" />
            ))}
          </div>
        ) : (
          <div className="space-y-2.5">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-[108px] w-full rounded-xl bg-card" />
            ))}
          </div>
        )
      ) : isError ? (
        <div role="alert">
          <ErrorState message="Không thể tải danh sách dự án. Vui lòng thử lại." onRetry={() => void refetch()} />
        </div>
      ) : projects.length === 0 ? (
        <EmptyState
          title="Không có dự án nào"
          description={filterControls.hasFilters
            ? 'Thử bỏ bộ lọc hoặc đổi từ khoá tìm kiếm.'
            : isQuanly && scope === 'mine'
              ? 'Bạn chưa thêm dự án nào. Chuyển sang tab "Tất cả" và bấm "Thêm" — không cần phê duyệt.'
              : 'Bạn chưa được phân quyền truy cập vào dự án nào.'}
          action={filterControls.hasFilters
            ? { label: 'Xóa bộ lọc', onClick: filterControls.clearFilters }
            : isQuanly && scope === 'mine'
              ? { label: 'Xem tất cả dự án', onClick: () => setScope('global') }
              : undefined}
          className="rounded-xl border border-dashed border-border/80 bg-card/78 px-6"
        />
      ) : (
        <div className="motion-safe:animate-fade-in-up">
          <div className="flex items-center gap-1.5 mb-2.5 px-1 text-xs text-muted-foreground">
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
            <span>Nhấn vào dự án để xem chi tiết</span>
          </div>
          {activeView === 'table' ? (
            <ProjectTable
              projects={projects}
              onOpen={handleProjectClick}
              onTimesheet={handleTimesheet}
              onToggleClaim={isQuanly ? handleToggleClaim : undefined}
              claimPendingId={claimPendingId}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
              {projects.map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  onOpen={() => handleProjectClick(project)}
                  onTimesheet={() => handleTimesheet(project)}
                  onToggleClaim={isQuanly ? handleToggleClaim : undefined}
                  claimPendingId={claimPendingId}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── PAGINATION ── */}
      {!isError && pagination && pagination.totalRecords > pagination.pageSize && (
        <div className="flex items-center justify-between gap-3 px-1 flex-wrap">
          <p className="text-[12px] text-muted-foreground">
            Hiển thị{' '}
            <span className="font-semibold text-foreground tabular-nums">
              {(currentPage - 1) * pagination.pageSize + 1}
            </span>
            –
            <span className="font-semibold text-foreground tabular-nums">
              {Math.min(currentPage * pagination.pageSize, pagination.totalRecords)}
            </span>{' '}
            trong{' '}
            <span className="font-semibold text-foreground tabular-nums">
              {pagination.totalRecords}
            </span>{' '}
            dự án
          </p>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => filterControls.setPage(Math.max(1, currentPage - 1))}
              disabled={currentPage <= 1 || isFetching}
              className={cn(
                'inline-flex items-center justify-center h-8 w-8 rounded-lg text-foreground/70 outline-brand transition-all focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2',
                'hover:bg-muted/60 hover:text-foreground',
                'disabled:opacity-30 disabled:cursor-not-allowed',
              )}
              aria-label="Trang trước"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((p) => {
                if (totalPages <= 7) return true;
                if (p === 1 || p === totalPages) return true;
                if (Math.abs(p - currentPage) <= 1) return true;
                return false;
              })
              .map((p, idx, arr) => {
                const prev = arr[idx - 1];
                const gap = prev !== undefined && p - prev > 1;
                return (
                  <span key={p} className="inline-flex items-center gap-1">
                    {gap && <span className="text-muted-foreground px-1 text-xs">…</span>}
                    <button
                      type="button"
                      onClick={() => filterControls.setPage(p)}
                      disabled={isFetching}
                      aria-label={`Trang ${p}`}
                      aria-current={p === currentPage ? "page" : undefined}
                      className={cn(
                        'min-w-8 h-8 px-2 rounded-lg text-[12px] font-semibold outline-brand transition-all tabular-nums focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2',
                        p === currentPage
                          ? 'bg-foreground text-background shadow-sm'
                          : 'text-foreground/70 hover:bg-muted/60 hover:text-foreground',
                      )}
                    >
                      {p}
                    </button>
                  </span>
                );
              })}

            <button
              type="button"
              onClick={() => filterControls.setPage(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage >= totalPages || isFetching}
              className={cn(
                'inline-flex items-center justify-center h-8 w-8 rounded-lg text-foreground/70 outline-brand transition-all focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2',
                'hover:bg-muted/60 hover:text-foreground',
                'disabled:opacity-30 disabled:cursor-not-allowed',
              )}
              aria-label="Trang sau"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* ── PAYSUB-155: release confirm (same copy as the Nhân viên page) ── */}
      <ConfirmDialog
        open={releaseTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReleaseTarget(null);
        }}
        title="Gỡ dự án khỏi danh sách?"
        description={
          releaseTarget
            ? `Toàn bộ nhân viên của dự án "${releaseTarget.name}" sẽ rời khỏi "Nhân viên của tôi". Bạn có thể thêm lại từ tab "Tất cả" bất kỳ lúc nào.`
            : ""
        }
        confirmText="Gỡ dự án"
        cancelText="Giữ lại"
        confirmVariant="destructive"
        loading={releaseProject.isPending}
        onConfirm={() => {
          if (!releaseTarget) return Promise.resolve();
          const target = releaseTarget;
          const { promise, resolve } = Promise.withResolvers<void>();
          releaseProject.mutate(target.id, { onSettled: () => resolve() });
          return promise;
        }}
      />
      </div>
    </div>
  );
};

export default ProjectsPage;
