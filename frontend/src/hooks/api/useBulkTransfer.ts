import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  billingService,
  type BulkTransferExportParams,
  type SendBulkTransferEmailParams,
} from '@/services/api/billing.service';
import { QueryKeys } from '@/lib/queryKeys';
import { showErrorNotification, showSuccessNotification } from '@/utils/error-handler';
/**
 * Chuyển lô hooks: the bank-file export from the timesheet page's Chuyển lô
 * dialog plus its mailing list, email dispatch and bank-result import. Keys
 * are module-scoped like the other api hooks.
 */
export const bulkTransferKeys = {
  all: ['bulk-transfer'] as const,
  recipients: ['bulk-transfer', 'recipients'] as const,
  result: ['bulk-transfer', 'result'] as const,
};

export const useBulkTransferRecipients = (enabled = true) =>
  useQuery({
    queryKey: bulkTransferKeys.recipients,
    queryFn: () => billingService.getBulkTransferRecipients(),
    enabled,
  });

export const useExportBulkTransfer = () =>
  useMutation({
    mutationFn: (params: BulkTransferExportParams) => billingService.exportBulkTransfer(params),
    onSuccess: () => showSuccessNotification('Đã tải file chuyển lô'),
    onError: (error: Error) => showErrorNotification(error),
  });

export const useSendBulkTransferEmail = () =>
  useMutation({
    mutationFn: (params: SendBulkTransferEmailParams) => billingService.sendBulkTransferEmail(params),
    onSuccess: () => showSuccessNotification('Đã gửi email chuyển lô'),
    onError: (error: Error) => showErrorNotification(error),
  });

/**
 * Upload one bank result file into the Chuyển lô trace-back. No success
 * toast: the dialog renders the per-row summary and failures inline.
 */
export const useImportBulkTransferResult = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => billingService.importBulkTransferResult(file),
    mutationKey: bulkTransferKeys.result,
    onSuccess: (result) => {
      if (result.timesheets_paid > 0) {
        void queryClient.invalidateQueries({ queryKey: QueryKeys.timesheets.all });
        void queryClient.invalidateQueries({ queryKey: QueryKeys.billing.all });
      }
    },
    onError: (error: Error) => showErrorNotification(error),
  });
};
