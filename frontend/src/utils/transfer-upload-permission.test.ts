import { describe, expect, it } from 'vitest';

import { canUploadTransferResult } from './transfer-upload-permission';

// PAYSUB-145 ruling: upload audience mirrors the casbin POST /billing/uploads
// policy — giamdoc is GET-only and must not see the upload entry point.
describe('canUploadTransferResult', () => {
  it.each(['admin', 'quanly', 'ketoan'] as const)('allows %s', (role) => {
    expect(canUploadTransferResult(role)).toBe(true);
  });

  it.each(['giamdoc', 'nhanvien'] as const)('denies %s', (role) => {
    expect(canUploadTransferResult(role)).toBe(false);
  });

  it('denies a missing role', () => {
    expect(canUploadTransferResult(undefined)).toBe(false);
    expect(canUploadTransferResult(null)).toBe(false);
  });
});
