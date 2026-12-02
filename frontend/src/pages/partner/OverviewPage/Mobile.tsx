import { PageHeader } from '@/components/shared/PageHeader';
import { getConsoleKicker } from '@/lib/console';
import { useLocation } from 'react-router-dom';
import { format, subMonths } from 'date-fns';
import { KyFeeSummaryTable } from '@/components/billing/KyFeeSummaryTable';
import { ReportPanel } from '@/components/billing/ReportPanel';
import { authManager } from '@/lib/auth';

/**
 * Mobile variant of Tổng quan (Fee Insights): dense one-row-per-month fee
 * table (PAYSUB-68) with the 12-month/year period selector. Fits 320px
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

      <KyFeeSummaryTable variant="mobile" withPeriod withExport />
    </div>
  );
};
