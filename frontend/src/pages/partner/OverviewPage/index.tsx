import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { format, subMonths } from 'date-fns';
import { RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { getConsoleKicker } from '@/lib/console';
import { useLocation } from 'react-router-dom';
import type { ApiError } from '@/services/api/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { KyFeeExportButton } from '@/components/billing/KyFeeExportButton';
import { KyPeriodToggle } from '@/components/billing/KyPeriodToggle';
import { ReportPanel } from '@/components/billing/ReportPanel';
import { authManager } from '@/lib/auth';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useBillingKySummary } from '@/hooks/api/useBillingDashboard';
import {
  DEFAULT_KY_PERIOD,
  filterKyMonthsByPeriod,
  kyPeriodOptions,
  type KyPeriod,
} from '@/utils/ky-summary-period';
import {
  buildFeeTrendSeries,
  buildMonthRows,
  formatVnd,
  KY_IDS,
} from './overviewData';

function KySummarySkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Đang tải dữ liệu tổng quan">
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

/**
 * Tổng quan (Fee Insights) — partner portal. Monthly Kỳ distinct table with
 * the tổng cộng row, the fee trend chart and the monthly fee report panel,
 * viewable as the trailing 12 months or one calendar year. Mobile variant
 * lives in Mobile.tsx.
 */
const FeeInsightsPage = () => {
  const location = useLocation();
  const kySummary = useBillingKySummary();
  const [period, setPeriod] = useState<KyPeriod>(DEFAULT_KY_PERIOD);

  const allMonths = useMemo(() => kySummary.data?.months ?? [], [kySummary.data]);
  const periods = useMemo(() => kyPeriodOptions(allMonths), [allMonths]);
  const visibleMonths = useMemo(
    () => filterKyMonthsByPeriod(allMonths, period),
    [allMonths, period],
  );

  // A refresh can shrink the window (clock month rollover); fall back to the
  // default period instead of rendering an empty year.
  useEffect(() => {
    if (period !== DEFAULT_KY_PERIOD && !periods.includes(period)) {
      setPeriod(DEFAULT_KY_PERIOD);
    }
  }, [periods, period]);

  if (kySummary.isError) {
    const error = kySummary.error as unknown as ApiError;
    // Non-JSON failure bodies (proxy 502/504 HTML, empty panic response)
    // carry no message — show the HTTP status or a connection fallback
    // instead of an empty string after the colon.
    const detail =
      error?.message?.trim() ||
      (error?.http_status ? `Lỗi máy chủ (HTTP ${error.http_status})` : "Lỗi kết nối đến máy chủ.");
    return (
      <div className="mx-auto max-w-[1280px] space-y-3 p-3 sm:p-4">
        <PageHeader
          title="Tổng quan"
          description="Thống kê phí theo tháng"
          kicker={getConsoleKicker(location.pathname)}
        />
        <Card>
          <CardContent role="alert" className="py-10 text-center text-sm text-destructive">
            Không thể tải dữ liệu tổng quan: {detail}
            <div className="mt-4 flex justify-center">
              <Button variant="outline" size="sm" onClick={() => void kySummary.refetch()}>
                <RefreshCw className="mr-1.5 size-3.5" aria-hidden="true" />
                Thử lại
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const feePerEmployeePerKyVnd = kySummary.data?.fee_per_employee_per_ky_vnd ?? 0;
  const { rows, total } = buildMonthRows(
    visibleMonths,
    feePerEmployeePerKyVnd,
  );
  const trendSeries = buildFeeTrendSeries(
    visibleMonths,
    feePerEmployeePerKyVnd,
  );

  return (
    <div className="mx-auto max-w-[1280px] space-y-3 p-3 sm:p-4">
      <PageHeader
        title="Tổng quan"
        description="Thống kê phí theo tháng"
        kicker={getConsoleKicker(location.pathname)}
      />

      {kySummary.isLoading ? (
        <KySummarySkeleton />
      ) : (
        <>
        <Card>
          <CardContent className="pt-6">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <KyFeeExportButton
                period={period}
                rows={rows.map((row) => ({
                  label: row.label,
                  kyCounts: row.kyCells.map((cell) => cell.distinct),
                  employeeKyTotal: row.employeeKyTotal,
                  feeVnd: row.feeVnd,
                }))}
                total={{
                  kyCounts: KY_IDS.map((ky) => total.kyTotals[ky]),
                  employeeKyTotal: total.employeeKyTotal,
                  feeVnd: total.feeVnd,
                }}
              />
              <KyPeriodToggle period={period} periods={periods} onPeriodChange={setPeriod} />
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tháng</TableHead>
                  {KY_IDS.map((ky) => (
                    <TableHead key={ky} className="text-right">
                      Kỳ {ky}
                    </TableHead>
                  ))}
                  <TableHead className="text-right">Tổng</TableHead>
                  <TableHead className="text-right">Phí tháng (₫)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.workMonth}>
                    <TableCell className="font-medium">{row.label}</TableCell>
                    {row.kyCells.map((cell) => (
                      <TableCell key={cell.ky} className="text-right tabular-nums">
                        {cell.distinct.toLocaleString('vi-VN')}
                      </TableCell>
                    ))}
                    <TableCell className="text-right font-semibold tabular-nums">
                      {row.employeeKyTotal.toLocaleString('vi-VN')}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatVnd(row.feeVnd)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell className="font-bold">{total.label}</TableCell>
                  {KY_IDS.map((ky) => (
                    <TableCell key={ky} className="text-right font-bold tabular-nums">
                      {total.kyTotals[ky].toLocaleString('vi-VN')}
                    </TableCell>
                  ))}
                  <TableCell className="text-right font-bold tabular-nums">
                    {total.employeeKyTotal.toLocaleString('vi-VN')}
                  </TableCell>
                  <TableCell className="text-right font-bold tabular-nums">
                    {formatVnd(total.feeVnd)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Xu hướng phí theo tháng (₫ — đơn giá {formatVnd(feePerEmployeePerKyVnd)}/Tổng)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {trendSeries.every((point) => point.feeVnd <= 0) ? (
              // All-zero series would render a meaningless 0–4 default
              // axis — show the empty state for it too.
              <p className="py-12 text-center text-sm text-muted-foreground">
                Chưa có dữ liệu phí
              </p>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={trendSeries} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
                    <YAxis
                      tickFormatter={(value: number) => formatVnd(value)}
                      tickLine={false}
                      axisLine={false}
                      fontSize={12}
                      width={90}
                    />
                    <Tooltip
                      formatter={(value) => [`${formatVnd(Number(value))} ₫`, 'Phí tháng']}
                    />
                    <Bar dataKey="feeVnd" name="Phí tháng" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* kept: sao kê report visibility (admin/giamdoc/ketoan) has no
            matching matrix capability — ketoan is read-everything here.
            PRD §3.5: ketoan xem/tải báo cáo phí nhưng KHÔNG sinh — chỉ admin/giamdoc sinh. */}
        {(authManager.getUserRole() === 'admin' ||
          authManager.getUserRole() === 'giamdoc' ||
          authManager.getUserRole() === 'ketoan') && (
          <ReportPanel
            workMonth={format(subMonths(new Date(), 1), 'yyyy-MM')}
            canGenerate={authManager.getUserRole() === 'admin' || authManager.getUserRole() === 'giamdoc'}
          />
        )}
        </>
      )}
    </div>
  );
};

export default FeeInsightsPage;
