import { describe, expect, it } from 'vitest';
import {
  DEFAULT_KY_PERIOD,
  filterKyMonthsByPeriod,
  kyPeriodOptions,
  kySummaryWindowMonths,
  type KyPeriod,
} from './ky-summary-period';

interface Month {
  work_month: string;
  counts: Record<string, number>;
}

const month = (workMonth: string): Month => ({ work_month: workMonth, counts: {} });

describe('kySummaryWindowMonths', () => {
  it('covers the current year to date plus the whole previous year', () => {
    // December: 12 + 12 = 24, exactly the API clamp.
    expect(kySummaryWindowMonths(new Date('2026-12-15'))).toBe(24);
    // January: previous year + the single current month.
    expect(kySummaryWindowMonths(new Date('2026-01-31'))).toBe(13);
    expect(kySummaryWindowMonths(new Date('2026-06-02'))).toBe(18);
  });
});

describe('kyPeriodOptions', () => {
  it('lists each year once, newest first, after the default period', () => {
    const options = kyPeriodOptions([
      month('2025-01'),
      month('2025-12'),
      month('2026-01'),
      month('2026-12'),
    ]);
    expect(options).toEqual<KyPeriod[]>(['2026', '2025']);
  });
});

describe('filterKyMonthsByPeriod', () => {
  const months = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.UTC(2025, i)); // 2025-01 .. 2026-02
    return month(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  });

  it('keeps only the trailing 12 months by default', () => {
    const visible = filterKyMonthsByPeriod(months, DEFAULT_KY_PERIOD);
    expect(visible.map((m) => m.work_month)).toEqual([
      '2025-03', '2025-04', '2025-05', '2025-06', '2025-07', '2025-08',
      '2025-09', '2025-10', '2025-11', '2025-12', '2026-01', '2026-02',
    ]);
  });

  it('keeps exactly one calendar year when a year is selected', () => {
    const visible = filterKyMonthsByPeriod(months, '2025');
    expect(visible.map((m) => m.work_month)).toEqual(Array.from({ length: 12 }, (_, i) => `2025-${String(i + 1).padStart(2, '0')}`));
  });

  it('returns an empty list for a year outside the window', () => {
    expect(filterKyMonthsByPeriod(months, '2024')).toEqual([]);
  });
});
