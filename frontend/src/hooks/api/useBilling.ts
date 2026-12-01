import { useMutation, useQuery } from '@tanstack/react-query';

import { billingService } from '@/services/api/billing.service';
import { showErrorNotification } from '@/utils/error-handler';

/**
 * Billing module hooks (FR-2/FR-3/FR-6). Keys are module-scoped: this module
 * owns its cache identity — no god-file registration needed.
 */
export const billingKeys = {
  all: ['billing'] as const,
  uploads: (workMonth: string) => ['billing', 'uploads', workMonth] as const,
  payCycles: (workMonth: string) => ['billing', 'pay-cycles', workMonth] as const,
  paidSeries: (from: string, to: string, projectId?: number) =>
    ['billing', 'paid-series', from, to, projectId ?? 'all'] as const,
  kySummary: (months: number) => ['billing', 'ky-summary', months] as const,
};

export const useBillingUploads = (workMonth: string) =>
  useQuery({
    queryKey: billingKeys.uploads(workMonth),
    queryFn: () => billingService.listUploads(workMonth),
    enabled: workMonth.length === 7,
  });

export const useEmployeePayCycles = (workMonth: string) =>
  useQuery({
    queryKey: billingKeys.payCycles(workMonth),
    queryFn: () => billingService.getEmployeePayCycles(workMonth),
    enabled: workMonth.length === 7,
  });

export const usePaidSeries = (from: string, to: string, projectId?: number) =>
  useQuery({
    queryKey: billingKeys.paidSeries(from, to, projectId),
    queryFn: () => billingService.getPaidSeries({ from, to, projectId }),
    enabled: from.length === 10 && to.length === 10,
  });

export const useKySummary = (months = 12) =>
  useQuery({
    queryKey: billingKeys.kySummary(months),
    // Surface the error state right away — the transport layer already
    // retries transient reads, and the table offers a "Thử lại" button
    // instead of a long silent backoff that keeps the skeleton up.
    retry: false,
    queryFn: () => billingService.getKySummary(months),
  });

export const useTransferUpload = (workMonth: string) => {
  const upload = useMutation({
    mutationFn: ({ cycle, file }: { cycle: number; file: File }) =>
      billingService.uploadTransferResult(cycle, workMonth, file),
    onError: (error: Error) => showErrorNotification(error),
  });
  return upload;
};
