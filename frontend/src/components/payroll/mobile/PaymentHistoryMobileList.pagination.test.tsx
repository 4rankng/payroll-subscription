import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PaymentHistoryMobileList } from './PaymentHistoryMobileList';
import type { PaymentHistory } from '@/types/api/payroll.types';

function row(i: number): PaymentHistory {
  return {
    stt: i,
    employee_id: i,
    employee_name: `NV ${i}`,
    employee_cccd: '031',
    project_id: 1,
    project_name: 'PA',
    position: '',
    total_paid_amount: 1_000,
    paid_date: '2026-11-10',
  };
}

describe('mobile payment history pagination footer', () => {
  it('states the visible range and page counter over the whole ledger', () => {
    render(
      <PaymentHistoryMobileList
        data={[row(51)]}
        pagination={{ page: 2, pageSize: 50, totalPages: 15, totalRecords: 719 }}
      />
    );

    const nav = screen.getByRole('navigation', { name: 'Phân trang lịch sử trả lương' });
    expect(nav.textContent).toContain('Đang xem 51–100 / 719');
    expect(nav.textContent).toContain('Trang 2/15');
  });

  it('clamps the range line to the final partial page', () => {
    render(
      <PaymentHistoryMobileList
        data={[row(700)]}
        pagination={{ page: 15, pageSize: 50, totalPages: 15, totalRecords: 719 }}
      />
    );

    const nav = screen.getByRole('navigation', { name: 'Phân trang lịch sử trả lương' });
    expect(nav.textContent).toContain('Đang xem 701–719 / 719');
  });

  it('pages with Trước/Sau and disables the edges of the ledger', () => {
    const onPageChange = vi.fn();
    const { rerender } = render(
      <PaymentHistoryMobileList
        data={[row(1)]}
        pagination={{ page: 1, pageSize: 50, totalPages: 3, totalRecords: 120 }}
        onPageChange={onPageChange}
      />
    );

    expect(screen.getByRole('button', { name: 'Trước' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Sau' }));
    expect(onPageChange).toHaveBeenCalledWith(2);

    rerender(
      <PaymentHistoryMobileList
        data={[row(101)]}
        pagination={{ page: 3, pageSize: 50, totalPages: 3, totalRecords: 120 }}
        onPageChange={onPageChange}
      />
    );
    expect(screen.getByRole('button', { name: 'Sau' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Trước' }));
    expect(onPageChange).toHaveBeenLastCalledWith(2);
  });

  it('shows no page control when the ledger is empty', () => {
    render(
      <PaymentHistoryMobileList
        data={[]}
        pagination={{ page: 1, pageSize: 50, totalPages: 0, totalRecords: 0 }}
      />
    );
    expect(screen.queryByRole('navigation', { name: 'Phân trang lịch sử trả lương' })).toBeNull();
  });
});
