import { describe, expect, it } from 'vitest';
import { PARTNER_NAV_ITEMS, partnerNavBuckets, partnerNavItems } from './partnerNav';

describe('partnerNav shortLabel (PAYSUB-57)', () => {
  it('gives the payment-history item a short mobile label only', () => {
    const item = PARTNER_NAV_ITEMS.find((nav) => nav.path === '/payment-history');
    expect(item?.title).toBe('Lịch sử trả lương');
    expect(item?.shortLabel).toBe('Lịch sử');
  });

  it('is the only nav item carrying a shortLabel', () => {
    expect(PARTNER_NAV_ITEMS.filter((nav) => nav.shortLabel)).toHaveLength(1);
  });

  it('keeps the full title for the desktop sidebar across roles', () => {
    for (const role of ['quanly', 'ketoan', 'giamdoc', 'admin']) {
      const item = partnerNavItems(role).find((nav) => nav.path === '/payment-history');
      expect(item?.title).toBe('Lịch sử trả lương');
      expect(item?.shortLabel).toBe('Lịch sử');
    }
  });

  it('splits tabs and overflow at the four-tab budget (PAYSUB-57)', () => {
    const quanly = partnerNavBuckets('quanly');
    expect(quanly.tabs.map((item) => item.title)).toEqual([
      'Tổng quan',
      'Dự án',
      'Nhân viên',
      'Bảng công',
    ]);
    expect(quanly.overflow.map((item) => item.title)).toEqual(['Lịch sử trả lương']);

    const ketoan = partnerNavBuckets('ketoan');
    expect(ketoan.tabs).toHaveLength(4);
    expect(ketoan.overflow.map((item) => item.title)).toEqual([
      'Lịch sử trả lương',
      'Sổ cái',
    ]);
  });
});
