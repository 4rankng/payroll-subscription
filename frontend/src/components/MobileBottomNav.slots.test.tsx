import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { partnerNavBuckets } from '@/config/partnerNav';
import type { NavGroup, NavLeaf } from './MobileBottomNav';

vi.mock('@/hooks/useBreakpoint', () => ({ useIsMobile: () => true }));

vi.mock('@/contexts', () => ({
  useBottomNav: () => ({ override: null, setOverride: vi.fn() }),
}));

vi.mock('@/hooks/api/useAuth', () => ({ useLogout: () => ({ mutate: vi.fn() }) }));
vi.mock('@/components/sheets/UserProfileSheet', () => ({ UserProfileSheet: () => null }));

import { MobileBottomNav } from './MobileBottomNav';

/** Mirrors PartnerLayout's bucket → nav-slot mapping. */
function navFor(role: string) {
  const { tabs, overflow } = partnerNavBuckets(role);
  const groups: NavGroup[] = tabs;
  const moreItems: NavLeaf[] = overflow.map(({ title, icon, path, end }) => ({
    title,
    icon,
    path,
    end,
  }));
  return { groups, moreItems };
}

// PAYSUB-131: the bar is exactly 5 slots (4 shared tabs + Thêm); the "Thêm"
// sheet carries the role extras plus Cài đặt and Đăng xuất. The old "Tài
// khoản" slot is gone — bell/avatar moved to the sticky top bar.
describe('MobileBottomNav slot budget', () => {
  it('keeps every ketoan label whole: 4 tabs + Thêm, overflow + Cài đặt/Đăng xuất inside the sheet', () => {
    const { groups, moreItems } = navFor('ketoan');
    render(
      <MemoryRouter>
        <MobileBottomNav groups={groups} moreItems={moreItems} />
      </MemoryRouter>
    );

    // The bar itself: exactly five slots, each with its full label.
    for (const label of ['Tổng quan', 'Dự án', 'Nhân viên', 'Bảng công']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Thêm' })).toBeInTheDocument();

    // Nothing cramped into the bar — Lịch sử trả lương, Sổ cái and the account
    // actions live behind "Thêm" so no label gets truncated at 390/360/320px.
    expect(screen.queryByText('Lịch sử')).toBeNull();
    expect(screen.queryByText('Sổ cái')).toBeNull();
    expect(screen.queryByText('Tài khoản')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }));
    expect(screen.getByText('Lịch sử trả lương')).toBeInTheDocument();
    expect(screen.getByText('Sổ cái')).toBeInTheDocument();
    expect(screen.getByText('Cài đặt')).toBeInTheDocument();
    expect(screen.getByText('Đăng xuất')).toBeInTheDocument();
    expect(screen.queryByText('Tài khoản')).toBeNull();
  });

  it('keeps every giamdoc label whole: shared tabs + Thêm, Người dùng inside the sheet', () => {
    const { groups, moreItems } = navFor('giamdoc');
    render(
      <MemoryRouter>
        <MobileBottomNav groups={groups} moreItems={moreItems} />
      </MemoryRouter>
    );

    // The bar: the four shared pages, full labels, nothing else.
    for (const label of ['Tổng quan', 'Dự án', 'Nhân viên', 'Bảng công']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByRole('button', { name: 'Thêm' })).toBeInTheDocument();
    expect(screen.queryByText('Người dùng')).toBeNull();
    expect(screen.queryByText('Lịch sử')).toBeNull();
    expect(screen.queryByText('Sổ cái')).toBeNull();
    expect(screen.queryByText('Tài khoản')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }));
    expect(screen.getByText('Người dùng')).toBeInTheDocument();
    expect(screen.getByText('Lịch sử trả lương')).toBeInTheDocument();
    expect(screen.getByText('Sổ cái')).toBeInTheDocument();
    expect(screen.getByText('Cài đặt')).toBeInTheDocument();
    expect(screen.getByText('Đăng xuất')).toBeInTheDocument();
    expect(screen.queryByText('Tài khoản')).toBeNull();
  });
});
