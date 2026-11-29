import { describe, expect, it } from 'vitest';
import { ADMIN_MENU_ITEMS } from '@/components/AdminSidebar';
import { ADMIN_MORE_ITEMS, ADMIN_NAV_GROUPS } from './AdminLayout';

// Standard I1: no feature is reachable on only one layout. Every desktop
// sidebar entry must also be reachable from the mobile bottom nav (tab slot)
// or the "Thêm" sheet, so admin on mobile never depends on typing a URL.
describe('admin desktop/mobile nav parity', () => {
  const mobileItems = [...ADMIN_NAV_GROUPS, ...ADMIN_MORE_ITEMS];

  it('keeps every desktop sidebar entry reachable on mobile', () => {
    for (const item of ADMIN_MENU_ITEMS) {
      expect(
        mobileItems.some((mobile) => mobile.path === item.path),
        `desktop entry ${item.title} (${item.path}) missing from mobile nav`,
      ).toBe(true);
    }
  });

  it('reaches payment history from the Thêm sheet with the desktop label', () => {
    const item = ADMIN_MORE_ITEMS.find((nav) => nav.path === '/payment-history');
    expect(item?.title).toBe('Lịch sử trả lương');
  });
});
