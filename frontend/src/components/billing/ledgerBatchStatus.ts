import type { BadgeProps } from '@/components/ui/badge';

export interface LedgerBatchStatus {
  label: string;
  variant: NonNullable<BadgeProps['variant']>;
}

const STATUS: Record<string, LedgerBatchStatus> = {
  verified: { label: 'Đã xác minh', variant: 'success' },
  pending: { label: 'Chờ xử lý', variant: 'secondary' },
  rejected: { label: 'Từ chối', variant: 'destructive' },
};

/** Display metadata for a transfer-upload batch's `status` field. */
export const ledgerBatchStatus = (status: string): LedgerBatchStatus =>
  STATUS[status] ?? STATUS.pending;
