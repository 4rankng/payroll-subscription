import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

// Service and toast spies via vi.hoisted — factories are hoisted above imports.
const { exportSpy, showErrorNotification, showSuccessNotification } = vi.hoisted(() => ({
  exportSpy: vi.fn(),
  showErrorNotification: vi.fn(),
  showSuccessNotification: vi.fn(),
}));

vi.mock('@/services/api/billing.service', () => ({
  billingService: { exportBankTransferHistories: exportSpy },
}));

vi.mock('@/utils/error-handler', async (importOriginal) => {
  const actual = await importOriginal<object>();
  return { ...actual, showErrorNotification, showSuccessNotification };
});

import { useExportBankTransferHistories } from './usePaymentHistory';

function createWrapper(qc: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

describe('useExportBankTransferHistories', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    exportSpy.mockResolvedValue(undefined);
  });

  it('exports through the billing service with the ledger filters (page keys stripped)', async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(() => useExportBankTransferHistories(), {
      wrapper: createWrapper(qc),
    });

    act(() => {
      result.current.mutate({ month: '2026-11', ky: 2, search: 'NGUYEN', page: 3, pageSize: 50 });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(exportSpy).toHaveBeenCalledWith({ month: '2026-11', ky: 2, search: 'NGUYEN' });
    expect(showSuccessNotification).toHaveBeenCalledWith('Đã tải file lịch sử trả lương');
    expect(showErrorNotification).not.toHaveBeenCalled();
  });

  it('surfaces download failures through the error toast (hook-level onError keeps the global handler silent)', async () => {
    exportSpy.mockRejectedValue(new Error('502'));
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(() => useExportBankTransferHistories(), {
      wrapper: createWrapper(qc),
    });

    act(() => {
      result.current.mutate({ month: '2026-11' });
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(showErrorNotification).toHaveBeenCalledTimes(1);
    expect(showSuccessNotification).not.toHaveBeenCalled();
  });
});
