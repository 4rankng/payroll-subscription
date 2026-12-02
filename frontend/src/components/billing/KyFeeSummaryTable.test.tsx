import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UseQueryResult } from '@tanstack/react-query';
import { useKySummary } from '@/hooks/api/useBilling';
import type { DashboardKySummary } from '@/services/api/billing.service';
import { KyFeeSummaryTable } from './KyFeeSummaryTable';

vi.mock('@/hooks/api/useBilling', () => ({
  useKySummary: vi.fn(),
}));

describe('KyFeeSummaryTable error state', () => {
  it('leaves the loading state and offers a retry that refetches', () => {
    const refetch = vi.fn().mockResolvedValue({});
    vi.mocked(useKySummary).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch,
    } as unknown as UseQueryResult<DashboardKySummary>);

    render(<KyFeeSummaryTable variant="mobile" />);

    expect(screen.getByRole('alert')).toHaveTextContent('Không thể tải số liệu theo kỳ.');
    expect(screen.queryByText('Đang tải số liệu kỳ…')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});

describe('KyFeeSummaryTable mobile density (PAYSUB-68)', () => {
  beforeEach(() => {
    vi.mocked(useKySummary).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    } as unknown as UseQueryResult<DashboardKySummary>);
  });

  it('ends the mobile panel at the last content row (flush body bottom)', () => {
    const { container } = render(<KyFeeSummaryTable variant="mobile" />);

    const body = container.querySelector('.console-panel-body');
    expect(body).not.toBeNull();
    // Flush bottom: below the table the page must keep only the bottom-nav
    // clearance, not the shared 12px body padding as dead space.
    expect(body?.className).toContain('pb-0');
  });

  it('keeps the desktop body padding unchanged', () => {
    const { container } = render(<KyFeeSummaryTable />);

    const body = container.querySelector('.console-panel-body');
    expect(body).not.toBeNull();
    expect(body?.className).not.toContain('pb-0');
  });
});

describe('KyFeeSummaryTable export gate (PAYSUB-156)', () => {
  it('disables the export button while loading (mobile, AC-03)', () => {
    vi.mocked(useKySummary).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
      refetch: vi.fn(),
    } as unknown as UseQueryResult<DashboardKySummary>);

    render(<KyFeeSummaryTable variant="mobile" withExport />);

    expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeDisabled();
  });

  it('renders no export button without withExport — Dashboard callers unaffected (AC-05)', () => {
    vi.mocked(useKySummary).mockReturnValue({
      data: {
        months: [{ work_month: '2026-01', counts: { '4': 20 } }],
        fee_per_employee_per_ky_vnd: 10000,
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as UseQueryResult<DashboardKySummary>);

    render(<KyFeeSummaryTable variant="mobile" />);

    expect(screen.queryByRole('button', { name: 'Xuất Excel' })).not.toBeInTheDocument();
  });
});
