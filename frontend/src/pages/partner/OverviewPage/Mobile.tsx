import { PageHeader } from '@/components/shared/PageHeader';
import { getConsoleKicker } from '@/lib/console';
import { useLocation } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useBillingReconStatus } from '@/hooks/api/useBillingDashboard';
import { KyFeeSummaryTable } from '@/components/billing/KyFeeSummaryTable';
import { authManager } from '@/lib/auth';
import { ReportPanel } from '@/components/billing/ReportPanel';
import { format, subMonths } from 'date-fns';
import { getCurrentMonthValue } from '@/utils/bankTransferHistoryHelpers';

const RECON_LABEL: Record<string, string> = {
  reconciled: 'Đã đối chiếu',
  waiting_file: 'Chờ file',
  mismatch: 'Có dòng lệch',
};

/** PRD §5.1 mobile: compact per-Kỳ reconciliation chips for the work month. */
function ReconStatusStrip({ workMonth }: { workMonth: string }) {
  const recon = useBillingReconStatus(workMonth);
  const byCycle = new Map((recon.data?.kyes ?? []).map((row) => [row.cycle, row]));

  return (
    <div className="grid grid-cols-2 gap-2">
      {[1, 2, 3, 4].map((ky) => {
        const row = byCycle.get(ky);
        const state = row?.state ?? 'waiting_file';
        return (
          <Card key={ky} className="min-w-0">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1">
              <CardTitle className="text-[13px] font-semibold">Kỳ {ky}</CardTitle>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  state === 'reconciled'
                    ? 'bg-emerald-100 text-emerald-800'
                    : state === 'mismatch'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-muted text-muted-foreground'
                }`}
              >
                {RECON_LABEL[state]}
              </span>
            </CardHeader>
            <CardContent className="text-[11px] tabular-nums text-muted-foreground">
              File: {row?.uploads ?? 0} · Thành công: {row ? `${row.matched_rows.toLocaleString('vi-VN')}/${row.parsed_rows.toLocaleString('vi-VN')}` : '0/0'}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

/**
 * Mobile variant of Tổng quan (Fee Insights): dense one-row-per-month fee
 * table (PAYSUB-68) under the recon strip and report panel. Fits 320px
 * without horizontal overflow; touch targets ≥ 44px.
 */
export const FeeInsightsPageMobile = () => {
  const location = useLocation();

  return (
    // pb-4: with ResponsivePage's .mobile-page 56px this reserves 72px — the
    // tallest mobile bottom-nav measured (partner nav wraps to 72px at 320px;
    // admin nav is 65px). Keep the table's last row clear of the fixed nav.
    <div className="mx-auto w-full max-w-full space-y-3 overflow-x-hidden px-3 pt-3 pb-4">
      <PageHeader
        title="Tổng quan"
        description="Thống kê phí theo tháng"
        kicker={getConsoleKicker(location.pathname)}
      />

      <ReconStatusStrip workMonth={getCurrentMonthValue()} />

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

      <KyFeeSummaryTable variant="mobile" />
    </div>
  );
};
