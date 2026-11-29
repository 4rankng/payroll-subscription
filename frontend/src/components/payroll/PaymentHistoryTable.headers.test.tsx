import { render, screen } from '@testing-library/react';
import { PaymentHistoryTable } from './PaymentHistoryTable';
import type { PaymentHistory } from '@/types/api/payroll.types';

const row = (over: Partial<PaymentHistory> = {}): PaymentHistory => ({
  stt: 1,
  employee_id: 1,
  employee_name: 'Nguyen Van A',
  employee_cccd: '012345678901',
  project_id: 1,
  project_name: 'Dự án A',
  position: 'Thợ',
  total_paid_amount: 1234567,
  paid_date: '2026-11-05',
  ky: 1,
  ky_window: '01/11 → 07/11',
  transfer_note: 'CK ky 1',
  bank_transaction_code: 'FT2611...',
  processed_at: '2026-11-05T14:35:00+07:00',
  ...over,
});

const pagination = { page: 1, pageSize: 50, totalPages: 1, totalRecords: 1 };

/** Every ledger header, in column order. Headers render their label in full
    (wrapping, never truncated) and the Thực nhận (kỳ) column was removed by
    owner request. */
const HEADERS = [
  'STT',
  'Nhân viên',
  'Kỳ thanh toán',
  'Ngày thanh toán',
  'Ghi chú CK',
  'Mã GD ngân hàng',
  'Thời gian xử lý',
  'Số tiền (₫)',
];

describe('PaymentHistoryTable header layout', () => {
  it('renders every header label in full with wrapping instead of truncation', () => {
    render(
      <PaymentHistoryTable
        data={[row()]}
        pagination={pagination}
        sorting={[{ id: 'processed_at', desc: true }]}
      />,
    );

    for (const label of HEADERS) {
      const el = screen.getByText(label);
      expect(el.textContent).toBe(label);
      expect(el.className).toContain('whitespace-normal');
      expect(el.className).not.toContain('truncate');
      expect(el.getAttribute('title')).toBeNull();
    }
    expect(screen.queryByText('Thực nhận (kỳ)')).toBeNull();
  });

  it('keeps the requested column sizes for the fixed table layout', () => {
    render(<PaymentHistoryTable data={[row()]} pagination={pagination} />);

    const sttHeader = screen.getByText('STT').closest('th') as HTMLElement;
    expect(sttHeader.style.width).toBe('56px');
    const dateHeader = screen.getByText('Ngày thanh toán').closest('th') as HTMLElement;
    expect(dateHeader.style.width).toBe('130px');
    // minWidth keeps fixed layout from squeezing a column below its size.
    expect(dateHeader.style.minWidth).toBe('130px');
  });
});
