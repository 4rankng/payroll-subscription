import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

// Service spy via vi.hoisted — factories are hoisted above imports.
const { getSpy } = vi.hoisted(() => ({ getSpy: vi.fn() }));

vi.mock('@/services/api/billing.service', () => ({
  billingService: { getBankTransferHistories: getSpy },
}));

import { useBankTransferHistories } from './usePaymentHistory';

function createWrapper(qc: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

const SUMMARY = { total_amount_vnd: 1_000, bank_entry_count: 719, employee_count: 279 };

function backendRow(i: number) {
  return {
    stt: i,
    employee_id: i,
    employee_name: `NV ${i}`,
    cccd: `0${i}`,
    project_id: 1,
    project_name: 'PA',
    position: '',
    amount_vnd: 1_000,
    pay_date: '2026-11-10',
    ky: 1,
    ky_window: '01/11 → 07/11',
    bank_transaction_code: `FT${i}`,
    processed_at: '2026-11-10T20:00:00+07:00',
    actual_received_vnd: 1_000,
  };
}

describe('useBankTransferHistories', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches every backend page so rows past the 500-row request cap stay reachable', async () => {
    // 719 bút toán — the PAYSUB-67 ledger size — across two backend pages.
    getSpy.mockImplementation(async (params: Record<string, unknown>) => {
      const page = params.page as number;
      const start = (page - 1) * 500;
      const rows = Array.from({ length: Math.min(500, 719 - start) }, (_, i) =>
        backendRow(start + i + 1)
      );
      return { rows, summary: SUMMARY, total: 719 };
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(
      () => useBankTransferHistories({ month: '2026-11', page: 11, pageSize: 50 }),
      { wrapper: createWrapper(qc) }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(getSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ month: '2026-11', page: 1, page_size: 500 })
    );
    expect(getSpy).toHaveBeenNthCalledWith(2, expect.objectContaining({ page: 2, page_size: 500 }));

    const rows = result.current.data?.rows ?? [];
    expect(rows).toHaveLength(719);
    expect(rows[500].stt).toBe(501);
    expect(rows[718].employee_name).toBe('NV 719');
    expect(result.current.data?.total).toBe(719);
    // The hook returns the full ledger; paging state echoes so consumers slice.
    expect(result.current.data?.page).toBe(11);
    expect(result.current.data?.page_size).toBe(50);
  });

  it('needs a single request when the month fits in one backend page', async () => {
    getSpy.mockResolvedValue({
      rows: [backendRow(1), backendRow(2)],
      summary: { total_amount_vnd: 0, bank_entry_count: 2, employee_count: 2 },
      total: 2,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(
      () => useBankTransferHistories({ month: '2026-11', ky: 3, search: 'NGUYEN', page: 1, pageSize: 50 }),
      { wrapper: createWrapper(qc) }
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(getSpy).toHaveBeenCalledTimes(1);
    expect(getSpy).toHaveBeenCalledWith(
      expect.objectContaining({ ky: 3, search: 'NGUYEN', page: 1, page_size: 500 })
    );
    expect(result.current.data?.rows).toHaveLength(2);
    expect(result.current.data?.total).toBe(2);
  });
});
