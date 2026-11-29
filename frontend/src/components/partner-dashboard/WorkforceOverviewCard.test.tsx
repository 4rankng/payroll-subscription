import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { WorkforceOverviewCard } from './WorkforceOverviewCard';

vi.mock('@/hooks/api/useDashboard', () => ({
  useDashboardSummary: () => ({
    isLoading: false,
    data: {
      total_employees: 1439,
      total_working_employees: 1185,
      total_paid_salary: 40_000_000,
      paid_salary_this_month: 12_500_000,
    },
  }),
}));

vi.mock('@/hooks/useBreakpoint', () => ({ useIsMobile: () => false }));
vi.mock('@/components/shared/console-charts', () => ({ ConsoleDonut: () => null }));
vi.mock('@/components/shared/console-panel', () => ({
  ConsolePanel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

// PAYSUB-129/130: the breakdown rows must keep both halves whole — the label
// is never cut ("Nghỉ / không ho…") and the whole "NV %" figure never splits
// across lines (it alone carries whitespace-nowrap).
describe('WorkforceOverviewCard breakdown rows', () => {
  it('shows the full inactive label and keeps the value on one line', () => {
    render(<WorkforceOverviewCard />);

    const label = screen.getByText('Nghỉ / không hoạt động');
    expect(label).not.toHaveClass('truncate');

    expect(screen.getByText('254 NV 18%')).toHaveClass('whitespace-nowrap');
    expect(screen.getByText('1.185 NV 82%')).toHaveClass('whitespace-nowrap');
  });
});
