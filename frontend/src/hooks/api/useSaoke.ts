import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import {
  billingService,
  type SaokeRecipients,
  type SaokeStatementSummary,
  type SendSaokeEmailParams,
} from '@/services/api/billing.service';
import { useBillingUploads, useEmployeePayCycles } from '@/hooks/api/useBilling';
import { buildLedgerBatches, type LedgerBatch } from '@/utils/saoke';
import { showErrorNotification, showSuccessNotification } from '@/utils/error-handler';

/**
 * Sổ cái / sao kê hooks. Keys are module-scoped like useBilling —
 * this module owns its cache identity.
 */
export const saokeKeys = {
  all: ['saoke'] as const,
  recipients: ['saoke', 'recipients'] as const,
};

const isWorkMonth = (value: string): boolean => /^\d{4}-\d{2}$/.test(value);

export const useSaokeRecipients = () =>
  useQuery({
    queryKey: saokeKeys.recipients,
    queryFn: () => billingService.getSaokeRecipients(),
  });

export const useUpdateSaokeRecipients = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (params: { to: string[]; cc: string[] }) => billingService.updateSaokeRecipients(params),
    onSuccess: (data: SaokeRecipients) => {
      queryClient.setQueryData(saokeKeys.recipients, data);
      showSuccessNotification('Đã lưu danh sách người nhận sao kê');
    },
    onError: (error: Error) => showErrorNotification(error),
  });
};

export const useExportSaoke = () =>
  useMutation({
    mutationFn: (workMonth: string) => billingService.exportSaoke(workMonth),
    onSuccess: () => showSuccessNotification('Đã tải file sao kê'),
    onError: (error: Error) => showErrorNotification(error),
  });

export const useSendSaokeEmail = () =>
  useMutation({
    mutationFn: (params: SendSaokeEmailParams) => billingService.sendSaokeEmail(params),
    onSuccess: () => showSuccessNotification('Đã gửi email sao kê'),
    onError: (error: Error) => showErrorNotification(error),
  });

/**
 * The per-project statement summary behind "Xem trước": each project's kỳ
 * lương window and amount for one work month. Pass `enabled=false` to hold
 * the fetch until the preview is requested.
 */
export const useSaokeSummary = (workMonth: string, enabled = true): UseQueryResult<SaokeStatementSummary> =>
  useQuery({
    queryKey: [...saokeKeys.all, 'summary', workMonth],
    queryFn: () => billingService.getSaokeSummary(workMonth),
    enabled: enabled && isWorkMonth(workMonth),
  });

export interface LedgerBatchesResult {
  batches: LedgerBatch[];
  isLoading: boolean;
  isError: boolean;
}

/**
 * The Sổ cái batch list: transfer uploads for one work month, each carrying
 * the settled amount summed from its per-employee paid rows.
 */
export const useLedgerBatches = (workMonth: string): LedgerBatchesResult => {
  const uploadsQuery = useBillingUploads(workMonth);
  const payCyclesQuery = useEmployeePayCycles(workMonth);

  const batches = useMemo(
    () => buildLedgerBatches(uploadsQuery.data ?? [], payCyclesQuery.data?.rows ?? []),
    [uploadsQuery.data, payCyclesQuery.data],
  );

  return {
    batches,
    isLoading: uploadsQuery.isLoading || payCyclesQuery.isLoading,
    isError: uploadsQuery.isError || payCyclesQuery.isError,
  };
};
