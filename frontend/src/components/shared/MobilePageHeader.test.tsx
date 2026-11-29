import { render, screen } from '@testing-library/react';
import { MobilePageHeader } from './MobilePageHeader';

vi.mock('@/hooks/api/useNotifications', () => ({
  useUnreadNotifications: () => ({ data: { count: 3 } }),
}));

vi.mock('@/components/shared/UserAvatarDropdown', () => ({
  UserAvatarDropdown: () => <div data-testid="avatar-dropdown" />,
}));

vi.mock('@/components/notifications', () => ({
  NotificationBadge: ({ count }: { count: number }) =>
    count > 0 ? <span data-testid="notification-badge">{count}</span> : null,
  NotificationSheet: () => null,
}));

// PAYSUB-131: the mobile top bar is ONE sticky 48px row merging the page
// title, the T11/2026 month pill, the notification bell and the avatar.
describe('MobilePageHeader', () => {
  it('renders the merged 48px sticky bar: title, month pill, bell, avatar', () => {
    render(
      <MobilePageHeader
        title="Tổng quan"
        kicker="Đối tác"
        month={{ value: '2026-11', onChange: vi.fn() }}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Tổng quan' })).toBeInTheDocument();

    const bar = screen.getByRole('banner');
    expect(bar).toHaveClass('sticky', 'top-0');
    expect(bar.querySelector('.h-12')).not.toBeNull();

    expect(screen.getByRole('button', { name: 'Chọn tháng' })).toHaveTextContent('T11/2026');
    expect(screen.getByRole('button', { name: /Thông báo/ })).toBeInTheDocument();
    expect(screen.getByTestId('avatar-dropdown')).toBeInTheDocument();
  });

  it('keeps back, subtitle and extra actions beside the bar controls', () => {
    render(
      <MobilePageHeader
        title="Sổ cái"
        subtitle="3 file kết quả"
        back={vi.fn()}
        actions={<button type="button">Xuất</button>}
      />,
    );

    expect(screen.getByRole('button', { name: 'Quay lại' })).toBeInTheDocument();
    expect(screen.getByText('3 file kết quả')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Xuất' })).toBeInTheDocument();
  });
});
