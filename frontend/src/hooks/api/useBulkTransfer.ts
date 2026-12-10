import { useMutation, useQuery } from '@tanstack/react-query';

import {
  billingService,
  type BulkTransferExportParams,
  type SendBulkTransferEmailParams,
} from '@/services/api/billing.service';
import { showErrorNotification, showSuccessNotification } from '@/utils/error-handler';

/**
 * Chuyển lô hooks: the bank-file export from the timesheet page's Chuyển lô
 * dialog plus its mailing list and email dispatch. Keys are module-scoped
 * like the other api hooks.
 */
export const bulkTransferKeys = {
  all: ['bulk-transfer'] as const,
  recipients: ['bulk-transfer', 'recipients'] as const,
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
