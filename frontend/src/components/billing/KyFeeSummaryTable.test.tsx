import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const { useKySummaryMock } = vi.hoisted(() => ({ useKySummaryMock: vi.fn() }));

vi.mock('@/hooks/api/useBilling', () => ({
  useKySummary: useKySummaryMock,
}));

import { KyFeeSummaryTable } from './KyFeeSummaryTable';

const KY_SUMMARY = {
  fee_per_employee_per_ky_vnd: 10_000,
  months: [
    { work_month: '2026-10', counts: {} },
    { work_month: '2026-11', counts: { '4': 20 } },
  ],
};

describe('KyFeeSummaryTable', () => {
  it('renders dense compact rows with full totals on mobile', () => {
    useKySummaryMock.mockReturnValue({ data: KY_SUMMARY, isLoading: false, isError: false });

    render(<KyFeeSummaryTable variant="mobile" />);

    // Compact work-month labels and headers keep every column visible at 320px.
    expect(screen.getByText('T11/2026')).toBeInTheDocument();
    expect(screen.getByText('K1')).toBeInTheDocument();
    expect(screen.getByText('K4')).toBeInTheDocument();
    expect(screen.getByText('NV×kỳ')).toBeInTheDocument();
    expect(screen.getByText('Phí')).toBeInTheDocument();

    // Per-month values: 20 distinct in Kỳ 4 of T11/2026, priced at 200.000 ₫ —
    // the value repeats in the row's NV×kỳ cell and the totals row.
    expect(screen.getAllByText('20')).toHaveLength(4);
    expect(screen.getAllByText('200.000 ₫')).toHaveLength(2);

    // Totals row keeps every aggregate visible (PAYSUB-68: nothing hidden).
    expect(screen.getByText('Tổng cộng')).toBeInTheDocument();
  });

  it('keeps the desktop headers and total label unchanged', () => {
    useKySummaryMock.mockReturnValue({ data: KY_SUMMARY, isLoading: false, isError: false });

    render(<KyFeeSummaryTable variant="desktop" />);

    expect(screen.getByText('Kỳ 1')).toBeInTheDocument();
    expect(screen.getByText('NV × kỳ')).toBeInTheDocument();
    expect(screen.getByText('Phí tháng')).toBeInTheDocument();
    expect(screen.getByText('Tổng 2 tháng')).toBeInTheDocument();
    expect(screen.queryByText('K1')).toBeNull();
    expect(screen.queryByText('Tổng cộng')).toBeNull();
  });
});
