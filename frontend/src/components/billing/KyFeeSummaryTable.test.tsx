import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
