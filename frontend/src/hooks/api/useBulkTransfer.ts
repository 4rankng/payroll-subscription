import { useMutation } from '@tanstack/react-query';

import { billingService, type BulkTransferExportParams } from '@/services/api/billing.service';
import { showErrorNotification, showSuccessNotification } from '@/utils/error-handler';

/**
 * Chuyển lô hooks: the bank-file export from the timesheet page's Chuyển lô
 * dialog. Keys are module-scoped like the other api hooks.
 */
export const bulkTransferKeys = {
  all: ['bulk-transfer'] as const,
};

export const useExportBulkTransfer = () =>
  useMutation({
    mutationFn: (params: BulkTransferExportParams) => billingService.exportBulkTransfer(params),
    onSuccess: () => showSuccessNotification('Đã tải file chuyển lô'),
    onError: (error: Error) => showErrorNotification(error),
  });
