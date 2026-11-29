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

function renderCanopy(
  overrides: {
    onChangePassword?: () => void;
    onLogout?: () => void;
    onNotificationClick?: () => void;
  } = {},
) {
  return render(
    <EmployeeCanopy
      employeeName="Vũ Đức Thắng"
      onNotificationClick={overrides.onNotificationClick ?? vi.fn()}
      onChangePassword={overrides.onChangePassword ?? vi.fn()}
      onLogout={overrides.onLogout ?? vi.fn()}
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

describe('EmployeeCanopy account menu (PAYSUB-127)', () => {
  it('anchors the menu below the canopy header so it cannot cover the Eye toggle', () => {
    renderCanopy();

    fireEvent.click(screen.getByRole('button', { name: 'Menu tài khoản' }));
    const menu = screen.getByRole('menu', { name: 'Menu tài khoản' });

    // Below the header box (top calc(100% + 6px)), above page content, solid
    // white surface — and OUTSIDE the overflow-hidden canopy section.
    expect(menu.className).toContain('top-[calc(100%+6px)]');
    expect(menu.className).toContain('z-40');
    expect(menu.className).toContain('bg-white');
    expect(menu.closest('section')).toBeNull();
  });

  it('closes the menu before running Đổi mật khẩu', () => {
    const onChangePassword = vi.fn();
    renderCanopy({ onChangePassword });

    fireEvent.click(screen.getByRole('button', { name: 'Menu tài khoản' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Đổi mật khẩu/ }));

    expect(onChangePassword).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes the menu before running Đăng xuất and on Escape', () => {
    const onLogout = vi.fn();
    renderCanopy({ onLogout });

    fireEvent.click(screen.getByRole('button', { name: 'Menu tài khoản' }));
    fireEvent.keyDown(screen.getByRole('menu', { name: 'Menu tài khoản' }), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Menu tài khoản' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Đăng xuất/ }));
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
