import { useMemo } from 'react';
import { formatFullCurrency, formatInt } from '@/utils/formatters';
import { ConsoleDonut } from '@/components/shared/console-charts';
import { ConsolePanel } from '@/components/shared/console-panel';
import { useDashboardSummary } from '@/hooks/api/useDashboard';
import { Skeleton } from '@/components/ui/skeleton';

interface WorkforceOverviewCardProps {
  month?: string;
}

/**
 * DASH-03: left summary card. Compact donut + 12px two-row
 * breakdown (label left, whole "NV %" figure right) and a full-width
 * two-column financial footer that always fills the panel height.
 */
export function WorkforceOverviewCard({ month }: WorkforceOverviewCardProps) {
  const { data: summary, isLoading } = useDashboardSummary(month);

  const { segments, totalEmployees } =
    useMemo(() => {
      if (!summary)
        return {
          segments: [],
          totalEmployees: 0,
        };
      const total = summary.total_employees;
      const working = summary.total_working_employees;
      const inactive = Math.max(0, total - working);
      const share = (value: number) =>
        total > 0 ? `${Math.round((value / total) * 100)}%` : '0%';
      return {
        totalEmployees: total,
        segments: [
        {
          label: 'Đang làm việc',
          value: working,
          display: `${formatInt(working)} NV ${share(working)}`,
          // High-contrast pair — emerald for active, neutral slate for
          // inactive; chart tokens 1/2 were near-identical greens.
          color: '#059669',
        },
        {
          label: 'Nghỉ / không hoạt động',
          value: inactive,
          display: `${formatInt(inactive)} NV ${share(inactive)}`,
          color: '#94A3B8',
        },
      ],
    };
  }, [summary]);

  return (
    <ConsolePanel
      kicker="Nhân sự"
      title="Tổng quan nhân sự"
      isFlush
      className="h-full w-full"
      bodyClassName="flex flex-1 flex-col justify-center"
    >
      {isLoading ? (
        <div className="flex items-center justify-center gap-4 px-4 py-6">
          <Skeleton className="size-24 rounded-full md:size-28" />
          <div className="space-y-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-4 w-24" />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-center gap-2 px-4 py-2 md:gap-4 md:py-5">
          {/* PAYSUB-131: donut + breakdown sit side by side at every width —
              84px ring on phones, 104px on desktop. The figure lives inside
              the ring hole (short "1.721 / Tổng NV" fits; full currency
              strings would not), freeing the beside-figure column for the
              legend so rows never overflow into min-content label collapse. */}
          <div className="flex items-center gap-3 md:gap-4">
            <ConsoleDonut
              segments={segments}
              centreValue={formatInt(totalEmployees)}
              centreLabel="Tổng NV"
              figureInside
            />
            {/* 12px breakdown rows: label left, whole "1.439 NV 82%" figure
                right (PAYSUB-130: justify-between gap-2, no dot separator).
                flex-1 + min-w-0: take the width left after the donut; whole
                units wrap instead of clipping (PAYSUB-129). flex-wrap on the
                row is the tight-width fallback: the value drops below the
                label rather than crushing the label to one word per line. */}
            <div className="min-w-0 flex-1 space-y-1.5">
              {segments.map((seg) => (
                // PAYSUB-129/130: label and value stay whole — the label wraps
                // as a unit instead of truncating ("Nghỉ / không ho…"), and
                // the value keeps one line ("1.439 NV 82%" never splits).
                <div key={seg.label} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[12px]">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: seg.color }}
                      aria-hidden
                    />
                    <span className="text-muted-foreground" title={seg.label}>{seg.label}</span>
                  </span>
                  <span className="shrink-0 whitespace-nowrap font-semibold tabular-nums text-foreground">
                    {seg.display}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Financial footer — single-line tabular figures, no orphan ₫. */}
          <div className="mt-auto grid grid-cols-2 gap-3 border-t pt-3">
            <div className="min-w-0">
              <p className="text-[11px] font-semibold leading-[1.35] tracking-[0.03em] text-muted-foreground">
                Tổng chi trả
              </p>
              <p className="truncate text-xs font-semibold tabular-nums text-foreground" title={formatFullCurrency(summary?.total_paid_salary ?? 0)}>
                {formatFullCurrency(summary?.total_paid_salary ?? 0)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold leading-[1.35] tracking-[0.03em] text-muted-foreground">
                Đã thanh toán
              </p>
              <p className="truncate text-xs font-semibold tabular-nums text-foreground" title={formatFullCurrency(summary?.paid_salary_this_month ?? 0)}>
                {formatFullCurrency(summary?.paid_salary_this_month ?? 0)}
              </p>
            </div>
          </div>
        </div>
      )}
    </ConsolePanel>
  );
}
