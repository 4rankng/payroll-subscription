import { memo, useEffect, useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { vi } from 'date-fns/locale';
import { RefreshCw } from 'lucide-react';
import { UploadCloud01 } from '@untitledui/icons';

import { useKySummary } from '@/hooks/api/useBilling';
import { formatFullCurrency as formatVND } from '@/utils/formatters';
import {
  DEFAULT_KY_PERIOD,
  filterKyMonthsByPeriod,
  kyPeriodOptions,
  kySummaryWindowMonths,
  type KyPeriod,
} from '@/utils/ky-summary-period';
import { Button } from '@/components/ui/button';
import { ConsolePanel } from '@/components/shared/console-panel';
import { KyPeriodToggle } from '@/components/billing/KyPeriodToggle';
import { KyFeeExportButton } from '@/components/billing/KyFeeExportButton';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

const KY_COUNT = 4;

type KyVariant = 'desktop' | 'mobile';

interface KyFeeSummaryTableProps {
  /** Rendering context — controls density and typography only. */
  variant?: KyVariant;
  /** How many trailing work months to show, newest last. */
  months?: number;
  /** Show the 12-month/year period selector (Tổng quan); callers without
   * it keep the fixed trailing window. */
  withPeriod?: boolean;
  /** PAYSUB-156: show the Xuất Excel button — only the Tổng quan mobile
   * table enables it; Dashboard callers stay export-free. */
  withExport?: boolean;
  className?: string;
}

function formatMonthLabel(workMonth: string): string {
  try {
    return format(parseISO(`${workMonth}-01`), 'MMM yyyy', { locale: vi });
  } catch {
    return workMonth;
  }
}

function cycleCountsRow(counts: Record<string, number>): number[] {
  const row: number[] = [];
  for (let cycle = 1; cycle <= KY_COUNT; cycle++) {
    row.push(counts[String(cycle)] ?? 0);
  }
  return row;
}

/**
 * FR-6 (3): per-month per-Kỳ table — distinct paid employees per Kỳ of each
 * work month, priced at the admin-configured subscription fee (BR-1, default
 * 10,000 VND/employee/Kỳ). Fed by GET /billing/dashboard/ky-summary, which
 * snapshots the fee server-side.
 */
export const KyFeeSummaryTable = memo(function KyFeeSummaryTable({
  variant = 'desktop',
  months = 12,
  withPeriod = false,
  withExport = false,
  className,
}: KyFeeSummaryTableProps) {
  const isMobile = variant === 'mobile';
  const [period, setPeriod] = useState<KyPeriod>(DEFAULT_KY_PERIOD);
  const { data, isLoading, isError, refetch } = useKySummary(
    withPeriod ? kySummaryWindowMonths() : months,
  );

  const periods = useMemo(() => kyPeriodOptions(data?.months ?? []), [data]);
  const visibleMonths = useMemo(
    () => filterKyMonthsByPeriod(data?.months ?? [], period),
    [data, period],
  );

  // A refresh can shrink the window (clock month rollover); fall back to the
  // default period instead of rendering an empty year.
  useEffect(() => {
    if (period !== DEFAULT_KY_PERIOD && !periods.includes(period)) {
      setPeriod(DEFAULT_KY_PERIOD);
    }
  }, [periods, period]);

  const rows = useMemo(
    () =>
      visibleMonths.map((month) => {
        const counts = cycleCountsRow(month.counts);
        const employeeKy = counts.reduce((sum, count) => sum + count, 0);
        // Mobile keeps the app's compact "T11/2026" work-month label so the
        // Tháng column stays readable at 320px (PAYSUB-68).
        const [year, monthNum] = month.work_month.split('-');
        return {
          workMonth: month.work_month,
          label: isMobile && year && monthNum ? `T${monthNum}/${year}` : formatMonthLabel(month.work_month),
          counts,
          employeeKy,
          feeVnd: employeeKy * (data?.fee_per_employee_per_ky_vnd ?? 0),
        };
      }),
    [visibleMonths, data, isMobile],
  );

  const totals = useMemo(() => {
    const kyTotals = [0, 0, 0, 0];
    for (const row of rows) {
      row.counts.forEach((count, index) => {
        kyTotals[index] += count;
      });
    }
    return {
      kyTotals,
      employeeKy: rows.reduce((sum, row) => sum + row.employeeKy, 0),
      feeVnd: rows.reduce((sum, row) => sum + row.feeVnd, 0),
    };
  }, [rows]);
  const hasAnyRecord = rows.some((row) => row.employeeKy > 0);

  const exportButton = withExport ? (
    <KyFeeExportButton
      period={period}
      rows={rows.map((row) => ({
        label: row.label,
        kyCounts: row.counts,
        employeeKyTotal: row.employeeKy,
        feeVnd: row.feeVnd,
      }))}
      total={{
        kyCounts: totals.kyTotals,
        employeeKyTotal: totals.employeeKy,
        feeVnd: totals.feeVnd,
      }}
    />
  ) : null;
  const periodToggle = withPeriod ? (
    <KyPeriodToggle period={period} periods={periods} onPeriodChange={setPeriod} />
  ) : null;
  const feeNote = data !== undefined && (
    <p className="text-xs text-muted-foreground">
      Phí: <span className="font-semibold text-foreground">{formatVND(data.fee_per_employee_per_ky_vnd)}</span>
      /NV/kỳ
    </p>
  );

  const cellSize = isMobile ? 'px-1 py-1.5 text-xs whitespace-nowrap' : 'px-2.5 py-1.5 text-[12px]';
  const headSize = isMobile ? 'px-1 py-1.5 text-[11px] whitespace-nowrap' : 'px-2.5 py-1.5 text-[11px] font-semibold leading-[1.35] tracking-[0.03em]';

  return (
    /* DASH-03: desktop variant fills the grid row height so both
       summary cards share bottom edges; mobile keeps its natural height.
       Mobile also ends the panel at the footer row (body bottom flush) so
       the page below the table is only the bottom-nav clearance — the
       shared body padding would otherwise sit between the last row and
       the page edge (PAYSUB-68). */
    <ConsolePanel
      className={cn('flex flex-col gap-3', !isMobile && 'h-full', className)}
      bodyClassName={isMobile ? 'pb-0' : undefined}
    >
      {isMobile ? (
        /* Mobile: title + fee share one row, controls sit on one compact
           row beneath — no full-width controls band or orphaned fee line. */
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-x-2">
            <p className="text-[13px] font-bold text-foreground">NV theo kỳ trả và phí</p>
            {feeNote}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {exportButton}
            {periodToggle}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold text-foreground">NV theo kỳ trả và phí</p>
          <div className="flex flex-wrap items-center justify-end gap-2">
            {exportButton}
            {periodToggle}
            {feeNote}
          </div>
        </div>
      )}

      {isLoading ? (
        <p className="text-sm text-muted-foreground">Đang tải số liệu kỳ…</p>
      ) : isError ? (
        <div role="alert" className="py-6 text-center">
          <p className="text-sm text-destructive">Không thể tải số liệu theo kỳ.</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
            <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
            Thử lại
          </Button>
        </div>
      ) : !hasAnyRecord ? (
        isMobile ? (
          <p className="text-sm text-muted-foreground">
            Chưa có kỳ nào được xác nhận thanh toán — số liệu xuất hiện sau khi kết quả chuyển khoản được tải lên và
            đối chiếu.
          </p>
        ) : (
          /* Desktop empty state: centered icon + informative copy only.
             Upload/đối soát chuyển khoản stays on its own surface — it is
             not a dashboard action (owner ruling). */
          <div className="flex flex-1 flex-col items-center justify-center gap-2 py-8 text-center">
            <UploadCloud01 className="h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
            <p className="max-w-xs text-xs leading-4 text-muted-foreground">
              Chưa có kỳ nào được xác nhận thanh toán — số liệu xuất hiện sau khi kết quả chuyển khoản được tải lên và
              đối chiếu.
            </p>
          </div>
        )
      ) : (
        <div className={cn('overflow-x-auto', !isMobile && 'flex-1')}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className={cn(headSize, 'sticky left-0 bg-card')}>Tháng</TableHead>
                {[1, 2, 3, 4].map((ky) => (
                  <TableHead key={ky} className={cn(headSize, 'text-right')}>
                    {isMobile ? `K${ky}` : `Kỳ ${ky}`}
                  </TableHead>
                ))}
                <TableHead className={cn(headSize, 'text-right')}>{isMobile ? 'NV×kỳ' : 'NV × kỳ'}</TableHead>
                <TableHead className={cn(headSize, 'text-right')}>{isMobile ? 'Phí' : 'Phí tháng'}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.workMonth}>
                  <TableCell className={cn(cellSize, 'sticky left-0 bg-card font-medium')}>{row.label}</TableCell>
                  {row.counts.map((count, index) => (
                    <TableCell key={index} className={cn(cellSize, 'text-right tabular-nums')}>
                      {count > 0 ? count.toLocaleString('vi-VN') : '—'}
                    </TableCell>
                  ))}
                  <TableCell className={cn(cellSize, 'text-right tabular-nums')}>{row.employeeKy}</TableCell>
                  <TableCell className={cn(cellSize, 'text-right font-semibold tabular-nums')}>
                    {row.feeVnd > 0 ? formatVND(row.feeVnd) : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell className={cn(cellSize, 'sticky left-0 bg-card')}>
                  {isMobile ? 'Tổng cộng' : `Tổng ${rows.length} tháng`}
                </TableCell>
                {totals.kyTotals.map((count, index) => (
                  <TableCell key={index} className={cn(cellSize, 'text-right font-bold tabular-nums')}>
                    {count.toLocaleString('vi-VN')}
                  </TableCell>
                ))}
                <TableCell className={cn(cellSize, 'text-right font-bold tabular-nums')}>
                  {totals.employeeKy.toLocaleString('vi-VN')}
                </TableCell>
                <TableCell className={cn(cellSize, 'text-right font-bold tabular-nums')}>
                  {formatVND(totals.feeVnd)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
    </ConsolePanel>
  );
});
