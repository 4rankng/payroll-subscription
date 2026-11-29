import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TooltipProvider } from '@/components/ui/tooltip';

const openModal = vi.fn();

// Vite define-injected at build time; the test runtime needs the global.
vi.stubGlobal('__APP_VERSION__', '0.0.0-test');

vi.mock('@/contexts', () => ({
  useAuth: () => ({
    user: { email: 'giamdoc@test.local', name: 'Giám đốc', username: 'giamdoc', role: 'giamdoc' },
  }),
}));

vi.mock('@/hooks/api/useAuth', () => ({ useLogout: () => ({ mutate: vi.fn() }) }));

vi.mock('@/hooks/api/useNotifications', () => ({
  useUnreadNotifications: () => ({ data: { count: 3, notifications: [] } }),
}));

vi.mock('@/hooks/useModalNavigation', () => ({
  useModalNavigation: () => ({ openModal }),
}));

vi.mock('@/hooks/useAdminTheme', () => ({
  useAdminTheme: () => ({ theme: 'light', toggle: vi.fn() }),
}));

vi.mock('@/components/sheets/UserProfileSheet', () => ({ UserProfileSheet: () => null }));
vi.mock('@/components/ui/user-avatar', () => ({ UserAvatar: () => null }));

import PartnerSidebar from './PartnerSidebar';
import { SidebarProvider } from '@/components/ui/sidebar';

// PAYSUB-128 regression: the partner shell (giamdoc/quanly/ketoan) lost the
// sidebar notification bell — only the moon toggle remained. The bell must
// sit in the quick-actions row like Admin, carry the unread badge, and open
// the shared notification sheet.
describe('PartnerSidebar notification bell', () => {
  it('renders the bell with the unread badge and opens the notification sheet', () => {
    render(
      <MemoryRouter>
        <SidebarProvider>
          <TooltipProvider>
            <PartnerSidebar />
          </TooltipProvider>
        </SidebarProvider>
      </MemoryRouter>,
    );

    const bell = screen.getByRole('button', { name: 'Thông báo (3 chưa đọc)' });
    expect(bell).toBeVisible();
    expect(bell).toHaveTextContent('3');

    fireEvent.click(bell);
    expect(openModal).toHaveBeenCalledWith('notification_sheet');
  });
});
