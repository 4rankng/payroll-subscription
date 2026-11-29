import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { EmployeeCanopy } from './EmployeeCanopy';
import type { EmployeeHomeViewModel } from '@/utils/employeePortal/mobileHome';

const model = {
  title: 'Kỳ lương của bạn',
  amountLabel: 'Tổng lương trong kỳ',
  amount: '592.000 đ',
  amountDescription: '2 ngày',
  amountDescriptionLabel: 'Ngày làm việc',
} as EmployeeHomeViewModel;

function renderCanopy() {
  return render(
    <EmployeeCanopy
      employeeName="Vũ Đức Thắng"
      onNotificationClick={vi.fn()}
      onChangePassword={vi.fn()}
      onLogout={vi.fn()}
      wallet={{ model, paidAmount: 0, totalAmount: 592_000 }}
    />
  );
}

describe('EmployeeCanopy wallet block (PAYSUB-70)', () => {
  it('keeps salary, paid and remaining amounts visible', () => {
    renderCanopy();

    expect(screen.getByText('Tổng lương trong kỳ')).toBeInTheDocument();
    expect(screen.getByText(/Đã nhận/)).toBeInTheDocument();
    expect(screen.getByText(/Còn lại/)).toBeInTheDocument();
    expect(screen.queryByText('••••••')).toBeNull();
  });

  it('masks every amount behind the eye toggle', () => {
    renderCanopy();

    fireEvent.click(screen.getByRole('button', { name: 'Ẩn số tiền' }));
    expect(screen.getAllByText(/••••••/)).toHaveLength(3);

    fireEvent.click(screen.getByRole('button', { name: 'Hiện số tiền' }));
    expect(screen.queryByText(/••••••/)).toBeNull();
  });

  it('keeps the notification and account menu entries reachable', () => {
    renderCanopy();

    expect(screen.getByRole('button', { name: 'Thông báo' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Menu tài khoản' })).toBeInTheDocument();
  });
});
