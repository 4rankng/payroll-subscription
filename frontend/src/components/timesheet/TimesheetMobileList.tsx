import { useMemo, useCallback, useState } from 'react';
import { Clock, Banknote, Briefcase, ChevronRight, ChevronDown } from 'lucide-react';
import { Timesheet } from '@/types/api/timesheet.types';
import { TimesheetEntryModal } from './components/TimesheetEntryModal';
import { groupTimesheetsByEmployeeDate, sortGroupedTimesheets } from './utils/timesheetGrouping';
import { formatCurrency, formatHours, formatInt } from '@/utils/formatters';
import { formatDate, getVietnameseWeekdayInfo, getMergedStatusBadge, getPaytypeText } from './utils/timesheetHelpers';
import { cn } from '@/lib/utils';
import { AccentStripCard, type AccentColor } from '@/components/shared/AccentStripCard';
import { EmptyState } from '@/components/shared/EmptyState';
import { MobilePagination } from '@/components/shared/MobilePagination';
import { useTimesheetContext } from './TimesheetContext';

export function TimesheetMobileList() {
  const { state, actions } = useTimesheetContext();
  const [selectedTimesheet, setSelectedTimesheet] = useState<Timesheet | null>(null);
  const [isEntryModalOpen, setIsEntryModalOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  const groupedTimesheets = useMemo(() => {
    const grouped = groupTimesheetsByEmployeeDate(state.timesheets);
    return sortGroupedTimesheets(grouped);
  }, [state.timesheets]);

  // PAYSUB-93: one section per consecutive run of same-date groups (the list
  // sorts date-first, so a run is a whole day). The sticky date header lives on
  // the section, its containing block, so it stays pinned for every card of
  // that day — a header wrapped with a single card can only stick ~100px and
  // then drifts, leaving long day groups with no visible date.
  const daySections = useMemo(() => {
    const sections: Array<{ date: string; groups: typeof groupedTimesheets }> = [];
    for (const group of groupedTimesheets) {
      const last = sections[sections.length - 1];
      if (last && last.date === group.date) {
        last.groups.push(group);
      } else {
        sections.push({ date: group.date, groups: [group] });
      }
    }
    return sections;
  }, [groupedTimesheets]);

  const handleEntryClick = (timesheet: Timesheet) => {
    setSelectedTimesheet(timesheet);
    setIsEntryModalOpen(true);
  };

  const handleEntryModalClose = useCallback(() => {
    setIsEntryModalOpen(false);
    setSelectedTimesheet(null);
  }, []);

  const toggleGroup = useCallback((key: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  if (state.isLoading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="console-panel p-4 animate-pulse space-y-2.5">
            <div className="flex justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 bg-muted rounded-full" />
                <div className="space-y-1.5">
                  <div className="h-3.5 bg-muted rounded w-28" />
                  <div className="h-3 bg-muted/60 rounded w-16" />
                </div>
              </div>
              <div className="h-5 bg-muted rounded-full w-16" />
            </div>
            <div className="flex gap-4 pt-1">
              <div className="h-3 bg-muted/60 rounded w-12" />
              <div className="h-3 bg-muted/60 rounded w-20" />
              <div className="h-3 bg-muted/60 rounded w-16 ml-auto" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (groupedTimesheets.length === 0) {
    return (
      <EmptyState
        icon={Clock}
        title="Không có dữ liệu"
        description="Thử điều chỉnh bộ lọc để xem kết quả"
      />
    );
  }

  return (
    <>
      <div className="space-y-2.5">
        {daySections.map((section, sectionIdx) => {
          const weekdayLabel = getVietnameseWeekdayInfo(section.date)?.label;
          const dateHeader = [weekdayLabel, formatDate(section.date, 'default')].filter(Boolean).join(', ');

          return (
            <section key={`${section.date}-${sectionIdx}`}>
              {/* Opaque underlay (bg-background) beneath the tinted header so
                  card content scrolling under the sticky header cannot bleed
                  through — same contract as the other solid sticky surfaces. */}
              <div className="sticky top-0 z-10 mb-2 bg-background">
                <div className="flex items-center gap-2 bg-muted/40 py-1.5">
                  <span className="whitespace-nowrap text-[11px] font-semibold text-foreground">{dateHeader}</span>
                  <span className="h-px flex-1 bg-border/70" />
                </div>
              </div>
              <div className="space-y-2.5">
                {section.groups.map((group) => {
                  const groupKey = `${group.employeeId}_${group.date}`;
                  const isExpanded = expandedGroups.has(groupKey);
                  const projectNames = [...new Set(group.entries.map(e => e.projectName))];
                  const projectDisplay = projectNames.length > 1
                    ? `${projectNames[0]} +${formatInt(projectNames.length - 1)}`
                    : projectNames[0];

                  const dominantStatus = group.entries.map(e => e.status).includes('pending_approval')
                    ? 'pending_approval'
                    : group.entries.map(e => e.status).includes('approved')
                      ? 'approved'
                      : group.entries[0]?.status;
                  const dominantPayment = group.entries.map(e => e.payment_status).includes('paid') ? 'paid' : group.entries[0]?.payment_status;

                  const accentColor: AccentColor = dominantStatus === 'rejected'
                    ? 'red'
                    : dominantStatus === 'pending_approval'
                      ? 'amber'
                      : dominantStatus === 'approved'
                        ? 'green'
                        : 'gray';

                  return (
                    <AccentStripCard
                      key={groupKey}
                      accentColor={accentColor}
                    >
                    <div
                      className="px-4 pt-3.5 pb-3 cursor-pointer active:bg-muted/40 transition-colors touch-manipulation"
                      onClick={() => {
                        if (group.entries.length === 1) handleEntryClick(group.entries[0]);
                        else toggleGroup(groupKey);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          if (group.entries.length === 1) handleEntryClick(group.entries[0]);
                          else toggleGroup(groupKey);
                        }
                      }}
                      aria-expanded={group.entries.length > 1 ? isExpanded : undefined}
                    >
                      <div className="flex items-start justify-between gap-2 mb-2.5">
                        <div className="min-w-0 flex-1">
                          {/* PAYSUB-61/PAYSUB-131: 12px dense value, names wrap
                              instead of ellipsizing — a clipped employee name hides
                              data (§5.7). */}
                          <p className="text-xs font-semibold text-foreground leading-tight break-words">{group.employeeName}</p>
                          {/* 11px meta line — the project keeps its ellipsis and
                              exposes the full display string via title. */}
                          <p className="text-[11px] text-muted-foreground mt-0.5 truncate flex items-center gap-1">
                            <Briefcase className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="truncate" title={projectDisplay}>{projectDisplay}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0 mt-0.5">
                          {getMergedStatusBadge(dominantStatus, dominantPayment)}
                          {group.entries.length > 1 ? (
                            <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', isExpanded && 'rotate-180')} />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-4 text-xs">
                        <div className="flex items-center gap-1.5">
                          <Clock className="h-3 w-3 text-muted-foreground shrink-0" />
                          <span className="font-medium text-muted-foreground tabular-nums">{formatHours(group.totalHours)}</span>
                        </div>
                        {/* PAYSUB-96: money is the primary anchor — right-aligned,
                            bold, tabular. */}
                        <div className="ml-auto flex items-center gap-1.5">
                          <Banknote className="h-3 w-3 text-muted-foreground shrink-0" />
                          <span className="font-semibold text-foreground tabular-nums">{formatCurrency(group.totalAmount)}</span>
                        </div>
                      </div>
                    </div>

                    {group.entries.length > 1 && isExpanded && (
                      <div className="border-t border-border/60 divide-y divide-border/40 bg-muted/[0.03]">
                        {group.entries.map((entry) => (
                          <div
                            key={entry.id}
                            className="px-4 py-3 flex items-center justify-between gap-3 cursor-pointer active:bg-muted/40 touch-manipulation"
                            onClick={() => handleEntryClick(entry)}
                          >
                            <div className="min-w-0 flex-1">
                              <p className="text-[11px] font-medium text-foreground truncate" title={entry.projectName}>{entry.projectName}</p>
                              <div className="flex items-center gap-2 mt-0.5">
                                <p className="text-[11px] text-muted-foreground">{getPaytypeText(entry.paytype)}</p>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <div className="text-right">
                                <p className="text-xs font-semibold text-foreground tabular-nums">{formatHours(entry.hours_worked)}</p>
                                <p className="text-xs text-muted-foreground tabular-nums">{formatCurrency(entry.amount)}</p>
                              </div>
                              {getMergedStatusBadge(entry.status, entry.payment_status)}
                              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                  </AccentStripCard>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {state.pagination && actions.pageChange && (
        <MobilePagination pagination={state.pagination} onPageChange={actions.pageChange} />
      )}

      {selectedTimesheet && (
        <TimesheetEntryModal
          isOpen={isEntryModalOpen}
          onClose={handleEntryModalClose}
          projectId={selectedTimesheet.project_id}
          projectName={selectedTimesheet.projectName}
          employeeId={selectedTimesheet.employee_id}
          employeeName={selectedTimesheet.employeeName}
          date={new Date(selectedTimesheet.date)}
          existingEntry={selectedTimesheet}
          onSuccess={handleEntryModalClose}
          onDelete={actions.delete}
          canDelete={actions.canDelete}
        />
      )}
    </>
  );
}
