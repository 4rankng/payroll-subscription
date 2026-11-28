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

/** Label → its intrinsic-width clamp in px. The clamp keeps the sort arrow
    inside its own fixed-layout column instead of bleeding over the next
    header's first letters at 1280px (PAYSUB-54). */
const HEADER_CLAMPS: [string, number][] = [
  ['STT', 20],
  ['Nhân viên', 94],
  ['Kỳ thanh toán', 78],
  ['Ngày thanh toán', 94],
  ['Ghi chú CK', 60],
  ['Mã GD ngân hàng', 94],
  ['Thời gian xử lý', 94],
  ['Số tiền (₫)', 68],
  ['Thực nhận (kỳ)', 86],
];

describe('PaymentHistoryTable header layout (PAYSUB-54)', () => {
  it('renders every sortable header label inside a width clamp', () => {
    render(
      <PaymentHistoryTable
        data={[row()]}
        pagination={pagination}
        sorting={[{ id: 'processed_at', desc: true }]}
      />,
    );

    for (const [label, maxWidth] of HEADER_CLAMPS) {
      const el = screen.getByTitle(label);
      expect(el.textContent).toBe(label);
      expect(el.style.maxWidth).toBe(`${maxWidth}px`);
    }
  });

  it('keeps the requested column sizes for the fixed table layout', () => {
    render(
      <PaymentHistoryTable data={[row()]} pagination={pagination} />,
    );

    const sttHeader = screen.getByTitle('STT').closest('th') as HTMLElement;
    expect(sttHeader.style.width).toBe('56px');
    const dateHeader = screen.getByTitle('Ngày thanh toán').closest('th') as HTMLElement;
    expect(dateHeader.style.width).toBe('130px');
    // minWidth keeps fixed layout from squeezing a column below its size.
    expect(dateHeader.style.minWidth).toBe('130px');
  });
});
