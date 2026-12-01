/**
 * Period selection for the Tổng quan per-Kỳ table: the trailing
 * 12 months (default) or one calendar year. Both views read a single
 * backend window — GET /billing/dashboard/ky-summary — sized to cover the
 * current year to date plus the whole previous year (12 + current month,
 * ≤ the API's 24-month clamp), so switching periods never refetches.
 */
export type KyPeriod = 'last12' | `${number}`;

export const DEFAULT_KY_PERIOD: KyPeriod = 'last12';

/** Backend window size: current year to date + full previous year. */
export function kySummaryWindowMonths(now = new Date()): number {
  // getMonth() is 0-based; December → 12 + 12 = 24, exactly the API clamp.
  return 12 + now.getMonth() + 1;
}

/** Selectable periods derived from the window, newest first. */
export function kyPeriodOptions<M extends { work_month: string }>(months: M[]): KyPeriod[] {
  const years = new Set<string>();
  for (const month of months) years.add(month.work_month.slice(0, 4));
  return [...years].sort((a, b) => b.localeCompare(a)) as KyPeriod[];
}

/** Months for the selected period: the trailing 12, or one calendar year. */
export function filterKyMonthsByPeriod<M extends { work_month: string }>(
  months: M[],
  period: KyPeriod,
): M[] {
  if (period === 'last12') return months.slice(-12);
  return months.filter((month) => month.work_month.startsWith(`${period}-`));
}
