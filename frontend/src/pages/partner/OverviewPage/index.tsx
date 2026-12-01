import { useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { getConsoleKicker } from '@/lib/console';
import { useLocation } from 'react-router-dom';
import type { ApiError } from '@/services/api/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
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
import { buildMonthRows, formatVnd, KY_IDS } from './overviewData';

function KySummarySkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Đang tải dữ liệu tổng quan">
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

/**
 * Tổng quan (Fee Insights) — partner portal. Monthly Kỳ distinct table with
 * the tổng cộng row, viewable as the trailing 12 months or one calendar
 * year. Mobile variant lives in Mobile.tsx.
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
        <Card>
          <CardContent className="pt-6">
            <div className="mb-2 flex justify-end">
              <Select value={period} onValueChange={(value) => setPeriod(value as KyPeriod)}>
                <SelectTrigger aria-label="Chọn kỳ xem" className="h-9 w-[170px] text-xs font-semibold">
                  <SelectValue />
                </SelectTrigger>
                {/* Opaque menu: solid card background, never translucent. */}
                <SelectContent align="end" className="bg-card shadow-lg">
                  <SelectItem value={DEFAULT_KY_PERIOD} className="text-xs">
                    12 tháng gần nhất
                  </SelectItem>
                  {periods.map((option) => (
                    <SelectItem key={option} value={option} className="text-xs">
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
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
                  <TableHead className="text-right">Phí tháng (đ)</TableHead>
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
      )}
    </div>
  );
};

export default FeeInsightsPage;
