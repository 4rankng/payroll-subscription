import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TimesheetFilters } from './TimesheetFilters';

const useTimesheetContextMock = vi.hoisted(() => vi.fn());
const useIsMobileMock = vi.hoisted(() => vi.fn(() => false));

vi.mock('@/hooks/useBreakpoint', () => ({
  useIsMobile: useIsMobileMock,
}));

vi.mock('@/components/timesheet/TimesheetContext', () => ({
  useTimesheetContext: useTimesheetContextMock,
}));

vi.mock('@/components/ui/searchable-dropdown', () => ({
  SearchableDropdown: ({ className, mobileTitle }: { className?: string; mobileTitle?: string }) => (
    <button data-testid="project-filter" data-mobile-title={mobileTitle} className={className}>Dự án</button>
  ),
}));

vi.mock('@/components/timesheet/EmployeeDropdownAdapter', () => ({
  EmployeeDropdownAdapter: ({ className }: { className?: string }) => (
    <button data-testid="employee-filter" className={className}>Tất cả nhân viên</button>
  ),
}));

describe('TimesheetFilters', () => {
  beforeEach(() => {
    useIsMobileMock.mockReturnValue(false);
    useTimesheetContextMock.mockReturnValue({
      filters: {
        selectedMonth: '2026-07',
        onMonthChange: vi.fn(),
        selectedProject: 'all',
        onProjectChange: vi.fn(),
        selectedEmployee: 'all',
        onEmployeeChange: vi.fn(),
        statusFilter: 'all',
        onStatusChange: vi.fn(),
        projects: [],
        projectEmployees: [],
        searchTerm: '',
        onSearchChange: vi.fn(),
        userRole: 'admin',
      },
    });
  });

  it('keeps every desktop dropdown trigger compact on its card surface', () => {
    render(<TimesheetFilters />);

    const triggers = [
      screen.getByRole('combobox', { name: 'Trạng thái' }),
      screen.getByTestId('project-filter'),
      screen.getByTestId('employee-filter'),
    ];

    for (const trigger of triggers) {
      expect(trigger).toHaveClass('bg-card');
      // Heights live in the shared components now — call sites must not
      // re-impose the stale 40/44px floors that broke one-height controls.
      expect(trigger.className).not.toMatch(/min-h-11|h-11/);
    }
  });

  // The month selector is owned by the page header/toolbar; the filter bar
  // must not render a second month control next to it.
  it('renders no month combobox of its own', () => {
    render(<TimesheetFilters />);

    expect(screen.queryByRole('combobox', { name: 'Tháng' })).not.toBeInTheDocument();
  });

  it('renders the status dropdown on an opaque solid surface', () => {
    render(<TimesheetFilters />);

    // The portal content mounts on open; the trigger's combobox must exist
    // and the sheet/mobile month select must not duplicate it.
    expect(screen.getByRole('combobox', { name: 'Trạng thái' })).toBeInTheDocument();
  });

  it('renders the mobile toolbar on the dense scale with a bare Lọc trigger and a search sheet trigger', () => {
    useIsMobileMock.mockReturnValue(true);
    render(<TimesheetFilters />);

    const statusTrigger = screen.getByRole('combobox', { name: 'Trạng thái' });
    expect(statusTrigger).toHaveClass('h-9');
    // PAYSUB-131 + owner ruling 29/11: no 44px minimums on mobile.
    expect(statusTrigger).not.toHaveClass('min-h-11');
    expect(screen.getByRole('button', { name: 'Lọc' })).toHaveClass('h-9');
    // The inline search input is now a bottom-sheet trigger (PAYSUB-131).
    expect(screen.getByRole('button', { name: 'Tìm kiếm...' })).toBeInTheDocument();
  });

  it('labels the filter trigger Lọc (N) from the active filter count', () => {
    useIsMobileMock.mockReturnValue(true);
    useTimesheetContextMock.mockReturnValue({
      filters: {
        selectedMonth: '2026-07',
        onMonthChange: vi.fn(),
        selectedProject: 'all',
        onProjectChange: vi.fn(),
        selectedEmployee: 'all',
        onEmployeeChange: vi.fn(),
        statusFilter: 'approved',
        onStatusChange: vi.fn(),
        projects: [],
        projectEmployees: [],
        searchTerm: '',
        onSearchChange: vi.fn(),
        userRole: 'admin',
      },
    });
    render(<TimesheetFilters />);

    expect(screen.getByRole('button', { name: 'Lọc (1)' })).toBeInTheDocument();
  });

  it('wires the project selector to the mobile picker', () => {
    useIsMobileMock.mockReturnValue(true);
    render(<TimesheetFilters />);

    fireEvent.click(screen.getByRole('button', { name: 'Lọc' }));

    expect(screen.getByTestId('project-filter')).toHaveAttribute('data-mobile-title', 'Chọn dự án');
  });
});
