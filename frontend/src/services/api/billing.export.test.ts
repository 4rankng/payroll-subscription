import { describe, expect, it, vi, beforeEach } from 'vitest';

// The export must go through the shared blob-download helper (which saves the
// file under the Content-Disposition filename), not apiClient.get's envelope
// unwrap — that path returned undefined and the click silently downloaded
// nothing (PAYSUB-53).
vi.mock('./client', () => ({
  apiClient: { download: vi.fn().mockResolvedValue(undefined) },
  createIdempotencyKey: vi.fn(() => 'test:idem'),
}));

import { billingService } from './billing.service';
import { apiClient } from './client';

const downloadMock = vi.mocked(apiClient.download);

describe('billingService.exportBankTransferHistories', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    downloadMock.mockResolvedValue(undefined);
  });

  it('requests the export as a blob download carrying the month filter', async () => {
    await billingService.exportBankTransferHistories({ month: '2026-11', ky: 1, search: 'Nguyen' });

    expect(downloadMock).toHaveBeenCalledTimes(1);
    expect(downloadMock).toHaveBeenCalledWith(
      '/payrolls/bank-transfer-histories/export?month=2026-11&ky=1&search=Nguyen',
      'lich-su-tra-luong-2026-11.xlsx',
    );
  });

  it('falls back to a static filename when no month is given', async () => {
    await billingService.exportBankTransferHistories();

    expect(downloadMock).toHaveBeenCalledWith(
      '/payrolls/bank-transfer-histories/export',
      'lich-su-tra-luong.xlsx',
    );
  });

  it('omits unset filters from the query string', async () => {
    await billingService.exportBankTransferHistories({ month: '2026-11' });

    const [url] = downloadMock.mock.calls[0] as [string, string];
    expect(url).toBe('/payrolls/bank-transfer-histories/export?month=2026-11');
  });
});
