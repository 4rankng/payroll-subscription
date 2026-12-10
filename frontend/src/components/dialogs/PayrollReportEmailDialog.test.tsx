import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';

import {
  useSaokeRecipients,
  useSaokeSummary,
  useSendSaokeEmail,
} from '@/hooks/api/useSaoke';
import type {
  EmailRecipients,
  SaokeStatementSummary,
  SendSaokeEmailParams,
  EmailSendResult,
} from '@/services/api/billing.service';
import { PayrollReportEmailDialog } from '@/components/dialogs/PayrollReportEmailDialog';

// Regression (PAYSUB-146): the send dialog hid the CC row entirely when the
// saved CC list was empty and had no editable CC field — adding a CC forced
// editing the globally persisted recipient list. The dialog must always show
// a CC (tùy chọn) field and send what it holds for that send.

vi.mock('@/hooks/api/useSaoke', () => ({
  saokeKeys: { all: ['saoke'] as const, recipients: ['saoke', 'recipients'] as const },
  useSaokeRecipients: vi.fn(),
  useSaokeSummary: vi.fn(),
  useSendSaokeEmail: vi.fn(),
}));

vi.mock('@/components/timesheet/TimesheetMonthSelector', () => ({
  TimesheetMonthSelector: () => null,
}));

vi.mock('@/components/dialogs/SaokePreviewPanel', () => ({
  SaokePreviewPanel: () => null,
}));

vi.mock('@/components/dialogs/EmailRecipientsDialog', () => ({
  EmailRecipientsDialog: () => null,
}));

const mutateAsync = vi.fn();

const mockHooks = (to: string[], cc: string[]) => {
  vi.mocked(useSaokeRecipients).mockReturnValue({
    data: { to, cc },
  } as unknown as UseQueryResult<EmailRecipients>);
  vi.mocked(useSaokeSummary).mockReturnValue({
    data: undefined,
    isPending: true,
  } as unknown as UseQueryResult<SaokeStatementSummary>);
  vi.mocked(useSendSaokeEmail).mockReturnValue({
    mutateAsync,
    isPending: false,
  } as unknown as UseMutationResult<EmailSendResult, Error, SendSaokeEmailParams>);
};

describe('PayrollReportEmailDialog CC field', () => {
  beforeEach(() => {
    mutateAsync.mockReset().mockResolvedValue({ status: 'success', message: 'Đã gửi' });
  });

  it('shows an editable CC field even when the saved CC list is empty', () => {
    mockHooks(['to@example.com'], []);
    render(<PayrollReportEmailDialog open onOpenChange={vi.fn()} />);

    expect(screen.getByLabelText('CC (tùy chọn)')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Nhập email...')).toBeInTheDocument();
  });

  it('sends the CC entered in the dialog', async () => {
    mockHooks(['to@example.com'], []);
    render(<PayrollReportEmailDialog open onOpenChange={vi.fn()} />);

    const input = screen.getByPlaceholderText('Nhập email...');
    fireEvent.change(input, { target: { value: 'cc@example.com' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    fireEvent.click(screen.getByRole('button', { name: 'Gửi email' }));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        work_month: expect.stringMatching(/^\d{4}-\d{2}$/),
        to: ['to@example.com'],
        cc: ['cc@example.com'],
      }),
    );
  });

  it('prefills CC from the saved list and sends it when untouched', async () => {
    mockHooks(['to@example.com'], ['saved@example.com']);
    render(<PayrollReportEmailDialog open onOpenChange={vi.fn()} />);

    expect(screen.getByText('saved@example.com')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Gửi email' }));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        work_month: expect.stringMatching(/^\d{4}-\d{2}$/),
        to: ['to@example.com'],
        cc: ['saved@example.com'],
      }),
    );
  });
});
