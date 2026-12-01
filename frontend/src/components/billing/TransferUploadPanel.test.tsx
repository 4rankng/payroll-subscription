import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UseMutationResult } from '@tanstack/react-query';

import { useTransferUpload } from '@/hooks/api/useBilling';
import type { TransferUploadResult } from '@/services/api/billing.service';
import { TransferUploadPanel } from './TransferUploadPanel';

// Regression (PAYSUB-145): a rejected upload (403 "Insufficient permissions")
// left the dialog completely silent — no toast, no inline text. The panel must
// always say what failed and how to recover.

vi.mock('@/hooks/api/useBilling', () => ({
  useTransferUpload: vi.fn(),
}));

type UploadVars = { cycle: number; file: File };
type UploadMutation = UseMutationResult<TransferUploadResult, Error, UploadVars>;

const mutate = vi.fn();
const onUploaded = vi.fn();

const mockUpload = () => {
  vi.mocked(useTransferUpload).mockReturnValue({
    mutate,
    isPending: false,
  } as unknown as UploadMutation);
};

const renderPanelAndSubmit = () => {
  render(<TransferUploadPanel workMonth="2026-11" onUploaded={onUploaded} />);
  const input = screen.getByLabelText(/File kết quả chuyển khoản/);
  fireEvent.change(input, {
    target: { files: [new File(['x'], 'kq-chuyen-khoan.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Tải lên và đối soát' }));
};

describe('TransferUploadPanel upload errors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpload();
  });

  it('explains a 403 inline and names who can upload', () => {
    mutate.mockImplementation((_vars, options) => {
      options?.onError?.({ message: 'Insufficient permissions', http_status: 403 });
    });
    renderPanelAndSubmit();

    expect(
      screen.getByText(/Bạn không có quyền tải lên kết quả chuyển khoản/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Nhờ quản trị viên, quản lý hoặc kế toán thực hiện/),
    ).toBeInTheDocument();
  });

  it('shows the server detail for other failures and clears the error on retry', () => {
    mutate.mockImplementation((_vars, options) => {
      options?.onError?.({ message: 'File không đúng định dạng', http_status: 400 });
    });
    renderPanelAndSubmit();

    expect(screen.getByText(/Tải lên thất bại/)).toBeInTheDocument();
    expect(screen.getByText(/File không đúng định dạng/)).toBeInTheDocument();

    // Picking a new file clears the stale error before the next attempt.
    const input = screen.getByLabelText(/File kết quả chuyển khoản/);
    fireEvent.change(input, {
      target: { files: [new File(['y'], 'khac.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })] },
    });
    expect(screen.queryByText(/Tải lên thất bại/)).not.toBeInTheDocument();
  });
});
