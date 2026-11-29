import { useQuery } from '@tanstack/react-query';

import { billingService, type DashboardKySummary, type ReconStatus } from '@/services/api/billing.service';

/**
 * Tổng quan (Fee Insights) dashboard hooks. Module-scoped query keys, same
 * convention as useBilling.ts.
 */
export const billingDashboardKeys = {
  all: ['billing-dashboard'] as const,
  /** Reuse the billing module's ky-summary cache identity. */
  kySummary: ['billing', 'ky-summary'] as const,
  reconStatus: (workMonth: string) => ['billing', 'recon-status', workMonth] as const,
};

/** PRD §5.1: current-month reconciliation state per Kỳ. */
export const useBillingReconStatus = (workMonth: string) =>
  useQuery<ReconStatus>({
    queryKey: billingDashboardKeys.reconStatus(workMonth),
    // Surface the error state instead of a silent backoff keeping the
    // skeleton up; the transport layer already retries transient reads.
    retry: false,
    queryFn: () => billingService.getReconStatus(workMonth),
  });

/** FR-6 Tổng quan: distinct employees per Kỳ for the last 12 months + fee. */
export const useBillingKySummary = () =>
  useQuery<DashboardKySummary>({
    queryKey: billingDashboardKeys.kySummary,
    // Same bounded retry as above: the page must leave its skeleton and show
    // the error state with a "Thử lại" button once the request has failed.
    retry: false,
    queryFn: () => billingService.getKySummary(12),
  });
