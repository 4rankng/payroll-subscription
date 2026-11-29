import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { partnerNavBuckets } from '@/config/partnerNav';
import type { NavGroup, NavLeaf } from './MobileBottomNav';

vi.mock('@/hooks/useBreakpoint', () => ({ useIsMobile: () => true }));

vi.mock('@/contexts', () => ({
  useAuth: () => ({
    user: { email: 'ketoan@test.local', name: 'Kế toán', username: 'ketoan' },
  }),
  useBottomNav: () => ({ override: null, setOverride: vi.fn() }),
}));

vi.mock('@/hooks/api/useAuth', () => ({ useLogout: () => ({ mutate: vi.fn() }) }));
vi.mock('@/hooks/api/useNotifications', () => ({
  useUnreadNotifications: () => ({ data: { count: 0 } }),
}));
vi.mock('@/hooks/useModalNavigation', () => ({
  useModalNavigation: () => ({ openModal: vi.fn() }),
}));
vi.mock('@/components/notifications', () => ({
  NotificationBadge: () => null,
  NotificationSheet: () => null,
}));
vi.mock('@/components/sheets/UserProfileSheet', () => ({ UserProfileSheet: () => null }));
vi.mock('@/components/ui/user-avatar', () => ({ UserAvatar: () => null }));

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

describe('MobileBottomNav slot budget', () => {
  it('keeps every ketoan label whole: 4 tabs + Thêm, overflow inside the sheet (PAYSUB-69)', () => {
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

    // Nothing cramped into the bar — Lịch sử trả lương, Sổ cái and Tài khoản
    // live behind "Thêm" so no 9px label gets truncated at 390/360/320px.
    expect(screen.queryByText('Lịch sử')).toBeNull();
    expect(screen.queryByText('Sổ cái')).toBeNull();
    expect(screen.queryByText('Tài khoản')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Thêm' }));
    expect(screen.getByText('Lịch sử trả lương')).toBeInTheDocument();
    expect(screen.getByText('Sổ cái')).toBeInTheDocument();
    expect(screen.getByText('Tài khoản')).toBeInTheDocument();
  });

  it('keeps every giamdoc label whole: shared tabs + Thêm, Người dùng inside the sheet (PAYSUB-74)', () => {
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
    expect(screen.getByText('Tài khoản')).toBeInTheDocument();
  });
});
