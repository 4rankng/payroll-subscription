import { useQuery } from '@tanstack/react-query';

import { billingService, type DashboardKySummary } from '@/services/api/billing.service';
import { kySummaryWindowMonths } from '@/utils/ky-summary-period';

/**
 * Tổng quan (Fee Insights) dashboard hooks. Module-scoped query keys, same
 * convention as useBilling.ts; the window size is part of the cache identity
 * so different windows never serve each other's rows.
 */
export const billingDashboardKeys = {
  all: ['billing-dashboard'] as const,
  kySummary: (months: number) => ['billing', 'ky-summary', months] as const,
};

/** FR-6 Tổng quan: distinct employees per Kỳ, current year + previous year
 * so the page can filter client-side between "12 tháng gần nhất" and a year. */
export const useBillingKySummary = () =>
  useQuery<DashboardKySummary>({
    queryKey: billingDashboardKeys.kySummary(kySummaryWindowMonths()),
    // Surface the error state instead of a silent backoff keeping the
    // skeleton up; the transport layer already retries transient reads.
    retry: false,
    queryFn: () => billingService.getKySummary(kySummaryWindowMonths()),
  });
