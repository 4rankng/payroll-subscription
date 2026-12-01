import { beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '@/components/ui/sonner';
import { showBulkOperationNotification } from '@/utils/error-handler';

// Regression (PAYSUB-148): the bulk-reject toast read a nonexistent
// total_rejected field and always reported "Đã loại 0 bản ghi" although the
// rows were really rejected. The bulk reject response carries rejected_count.

vi.mock('@/components/ui/sonner', () => ({
  toast: vi.fn(),
}));

describe('showBulkOperationNotification', () => {
  beforeEach(() => {
    vi.mocked(toast).mockClear();
  });

  it('reports rejected_count from the bulk reject response', () => {
    showBulkOperationNotification({ rejected_count: 3, failed: 0 }, 'reject');

    expect(toast).toHaveBeenCalledWith('Thành công', {
      description: 'Đã loại 3 bản ghi',
      duration: 3000,
    });
  });

  it('reports zero rejected when the response omits rejected_count', () => {
    showBulkOperationNotification({ failed: 0 }, 'reject');

    expect(toast).toHaveBeenCalledWith('Thành công', {
      description: 'Đã loại 0 bản ghi',
      duration: 3000,
    });
  });

  it('keeps counting approved rows on the approve path', () => {
    showBulkOperationNotification({ approved: 2, skipped: 0, failed: 0 }, 'approve');

    expect(toast).toHaveBeenCalledWith('Thành công', {
      description: 'Đã phê duyệt 2 bản ghi',
      duration: 3000,
    });
  });
});
