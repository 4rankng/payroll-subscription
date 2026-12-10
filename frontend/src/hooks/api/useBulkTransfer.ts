import { useMutation, useQuery } from '@tanstack/react-query';

import {
  billingService,
  type BulkTransferExportParams,
  type SendBulkTransferEmailParams,
} from '@/services/api/billing.service';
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
export const useImportBulkTransferResult = () =>
  useMutation({
    mutationFn: (file: File) => billingService.importBulkTransferResult(file),
    mutationKey: bulkTransferKeys.result,
    onError: (error: Error) => showErrorNotification(error),
  });
