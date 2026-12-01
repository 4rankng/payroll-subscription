import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { Timesheet } from '@/types/api/timesheet.types';
import { TimesheetGroupedTable } from './TimesheetGroupedTable';

// Regression (PAYSUB-149): the mandatory rejection_reason stored on bulk
// reject rendered nowhere — the expanded entry row showed only the group's
// "N loại" badge. The expanded row must show "Lý do loại".

const rejectedEntry: Timesheet = {
  id: 5, project_id: 10, employee_id: 20, date: '2026-07-14',
  hours_worked: 8, paytype: 'Có Tay Nghề.ngày thường.ca ngày',
  hour_type: 'ca ngày', day_type: 'ngày thường', payrate_id: 1,
  payrate: 43_750, amount: 350_000, status: 'rejected', payment_status: 'pending',
  created_by: 1, created_at: '2026-07-14T00:00:00Z', updated_at: '2026-07-14T00:00:00Z',
  rejection_reason: 'QA batch C3 01/12 - kiem tra',
  projectName: 'PQC Hải Phòng', projectCode: 'PQC-HP', employeeName: 'Lê Thị Hằng', employeeCode: '031306002190',
};

const renderTable = (timesheets: Timesheet[]) => {
  const onToggleGroup = vi.fn();
  const onRowClick = vi.fn();
  return render(
    <MemoryRouter>
      <TimesheetGroupedTable
        timesheets={timesheets}
        userRole="giamdoc"
        expandedGroups={new Set(['20_rejected'])}
        onToggleGroup={onToggleGroup}
        onRowClick={onRowClick}
      />
    </MemoryRouter>,
  );
};

describe('TimesheetGroupedTable rejection reason', () => {
  it('shows the reason under the expanded rejected entry row', () => {
    renderTable([rejectedEntry]);

    expect(screen.getByText('Lý do loại:')).toBeInTheDocument();
    expect(screen.getByText('QA batch C3 01/12 - kiem tra')).toBeInTheDocument();
  });

  it('shows no reason line when the entry has none', () => {
    renderTable([{ ...rejectedEntry, rejection_reason: undefined }]);

    expect(screen.queryByText('Lý do loại:')).not.toBeInTheDocument();
  });
});
