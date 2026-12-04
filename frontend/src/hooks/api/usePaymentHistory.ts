import { useQuery, useMutation } from '@tanstack/react-query';
import { billingService } from '@/services/api/billing.service';
import { getCurrentMonthValue } from '@/utils/bankTransferHistoryHelpers';
import { showErrorNotification, showSuccessNotification } from '@/utils/error-handler';
import type { PaymentHistory, PaymentHistoryFilters } from '@/types/api/payroll.types';
import { QueryKeys } from '@/lib/queryKeys';

export interface PaymentHistoryResult {
  rows: PaymentHistory[];
  summary: { total_amount_vnd: number; bank_entry_count: number; employee_count: number };
  total: number;
  page: number;
  page_size: number;
}

/** Rows per request — the backend caps page_size at 500. */
const PAGE_FETCH_SIZE = 500;

function mapBackendRow(row: Record<string, unknown>): PaymentHistory {
  return {
    stt: (row.stt as number) ?? undefined,
    employee_id: (row.employee_id as number) ?? 0,
    employee_name: (row.employee_name as string) ?? '',
    employee_cccd: (row.cccd as string) ?? '',
    project_id: (row.project_id as number) ?? 0,
    project_name: (row.project_name as string) ?? '',
    position: (row.position as string) ?? '',
    total_paid_amount: (row.amount_vnd as number) ?? 0,
    paid_date: (row.pay_date as string) ?? '',
    ky: (row.ky as number) ?? undefined,
    ky_window: (row.ky_window as string) ?? undefined,
    transfer_note: (row.transfer_note as string) ?? undefined,
    bank_transaction_code: (row.bank_transaction_code as string) ?? undefined,
    processed_at: (row.processed_at as string) ?? undefined,
    actual_received_vnd: (row.actual_received_vnd as number) ?? undefined,
  };
}

/** Filters minus the paging keys — paging happens client-side after the fetch. */
function ledgerParams(filters: PaymentHistoryFilters, page: number): Record<string, unknown> {
  const params: Record<string, unknown> = {
    month: filters.month ?? getCurrentMonthValue(),
    page,
    page_size: PAGE_FETCH_SIZE,
  };
  if (filters.ky) params.ky = filters.ky;
  if (filters.search) params.search = filters.search;
  return params;
}

/** One backend page of the merged month ledger. */
async function fetchLedgerPage(
  filters: PaymentHistoryFilters,
  page: number
): Promise<{ rows: PaymentHistory[]; summary: PaymentHistoryResult['summary']; total: number }> {
  const res = await billingService.getBankTransferHistories(ledgerParams(filters, page));
  const data = res as unknown as Record<string, unknown> | undefined;
  return {
    rows: ((data?.rows as Record<string, unknown>[] | undefined) ?? []).map(mapBackendRow),
    summary:
      (data?.summary as PaymentHistoryResult['summary'] | undefined) ?? {
        total_amount_vnd: 0,
        bank_entry_count: 0,
        employee_count: 0,
      },
    total: (data?.total as number | undefined) ?? 0,
  };
}

/** PRD §5.7: one work month per query, Kỳ 1-4 + name/CCCD/code search server-side.
 * The merged ledger is fetched in full (500 rows per request), then paginated
 * client-side at the PRD's 50 lines/page so every bút toán stays reachable. */
export function useBankTransferHistories(filters: PaymentHistoryFilters) {
  const month = filters.month ?? getCurrentMonthValue();
  return useQuery<PaymentHistoryResult>({
    queryKey: QueryKeys.bankTransfers.history({ month, ky: filters.ky, search: filters.search }),
    // Surface failures without a silent backoff — the transport layer already
    // retries transient reads, and the UI offers an explicit "Thử lại" button.
    // Stacked query retries kept the skeleton up well past a reasonable wait.
    retry: false,
    queryFn: async () => {
      const first = await fetchLedgerPage(filters, 1);
      const total = first.total || first.rows.length;
      const backendPages = Math.ceil(total / PAGE_FETCH_SIZE);
      const rest =
        backendPages > 1
          ? await Promise.all(
              Array.from({ length: backendPages - 1 }, (_, i) => fetchLedgerPage(filters, i + 2))
            )
          : [];
      return {
        rows: [...first.rows, ...rest.flatMap((page) => page.rows)],
        summary: first.summary,
        total,
        page: filters.page ?? 1,
        page_size: filters.pageSize ?? 50,
      };
    },
  });
}

export function useExportBankTransferHistories() {
  return useMutation({
    mutationFn: async (filters: PaymentHistoryFilters) => {
      const params: Record<string, unknown> = {
        month: filters.month ?? getCurrentMonthValue(),
      };
      if (filters.ky) params.ky = filters.ky;
      if (filters.search) params.search = filters.search;
      // The service owns the blob download (same flow as the sao kê export):
      // the file is saved under the Content-Disposition filename the backend
      // sends.
      await billingService.exportBankTransferHistories(params);
    },
    onSuccess: () => showSuccessNotification('Đã tải file lịch sử trả lương'),
    onError: (error: Error) => showErrorNotification(error),
  });
}
