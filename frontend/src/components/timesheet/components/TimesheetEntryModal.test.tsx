import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Timesheet } from '@/types/api/timesheet.types';
import { TimesheetEntryModal } from './TimesheetEntryModal';
import { useTimesheetEntryForm } from './useTimesheetEntryForm';
import type { TimesheetEntryForm } from './useTimesheetEntryForm';

vi.mock('./useTimesheetEntryForm', () => ({
  useTimesheetEntryForm: vi.fn(),
}));

const entry: Timesheet = {
  id: 5, project_id: 10, employee_id: 20, date: '2026-07-14',
  hours_worked: 8, paytype: 'Có Tay Nghề.ngày thường.ca ngày',
  hour_type: 'ca ngày', day_type: 'ngày thường', payrate_id: 1,
  payrate: 43_750, amount: 350_000, status: 'pending_approval', payment_status: 'pending',
  created_by: 1, created_at: '2026-07-14T00:00:00Z', updated_at: '2026-07-14T00:00:00Z',
  projectName: 'PQC Hải Phòng', projectCode: 'PQC-HP', employeeName: 'Lê Thị Hằng', employeeCode: '031306002190',
};

function baseForm(overrides: Partial<TimesheetEntryForm> = {}): TimesheetEntryForm {
  return {
    formData: { hoursWorked: 8, hourType: 'ca ngày', dayType: 'Ngày thường' },
    isLoading: false,
    isPayrateLoading: false,
    isPayrateError: false,
    payrateForbidden: false,
    isPayUnitLoading: false,
    isPayUnitError: false,
    availableHourTypes: ['ca ngày'],
    availableDayTypes: ['Ngày thường'],
    isHourTypeValid: true,
    dateValidation: { isValid: true, errorMessage: '' },
    liveAmount: 350_000,
    displayAmount: 350_000,
    displayPayrate: 43_750,
    isFlexibleProject: false,
    displayProjectName: 'PQC Hải Phòng',
    displayEmployeeName: 'Lê Thị Hằng',
    displayEmployeeCode: '031306002190',
    isReadOnly: true,
    isEditing: true,
    canSaveAndApprove: false,
    statusBadge: { label: 'Chờ duyệt', cls: 'bg-amber-100 text-amber-800 border border-amber-200' },
    user: { role: 'giamdoc' },
    rejectTimesheetMutation: { isPending: false },
    resetTimesheetMutation: { isPending: false },
    handleSave: vi.fn(),
    handleSaveAndApprove: vi.fn(),
    handleDelete: vi.fn(),
    handleFormChange: vi.fn(),
    handleHoursChange: vi.fn(),
    handleApprove: vi.fn(),
    handleReject: vi.fn(),
    handleReset: vi.fn(),
    ...overrides,
  };
}

function renderModal(form: TimesheetEntryForm, entryOverride: Timesheet = entry) {
  vi.mocked(useTimesheetEntryForm).mockReturnValue(form);
  return render(
    <TimesheetEntryModal
      isOpen
      onClose={() => {}}
      projectId={10}
      projectName="PQC Hải Phòng"
      employeeId={20}
      employeeName="Lê Thị Hằng"
      date={new Date('2026-07-14T00:00:00Z')}
      existingEntry={entryOverride}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('TimesheetEntryModal read-only footer', () => {
  // Regression: a giamdoc on a pending entry views the modal read-only and
  // must still get "Duyệt & Lưu" — approving without a save round-trip.
  it('shows Duyệt & Lưu for an approver on a read-only pending entry', () => {
    const form = baseForm({ canSaveAndApprove: true });
    renderModal(form);

    fireEvent.click(screen.getByRole('button', { name: /Duyệt & Lưu/ }));

    expect(form.handleApprove).toHaveBeenCalledTimes(1);
    expect(form.handleSaveAndApprove).not.toHaveBeenCalled();
    expect(form.handleSave).not.toHaveBeenCalled();
    // The footer keeps a close affordance (the dialog's built-in close also
    // answers to "Đóng" via its sr-only label).
    expect(screen.getAllByRole('button', { name: 'Đóng' }).length).toBeGreaterThan(0);
  });

  it('keeps the footer close-only when the role cannot approve', () => {
    renderModal(baseForm());

    expect(screen.queryByRole('button', { name: /Duyệt & Lưu/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Đóng' }).length).toBeGreaterThan(0);
  });
});

describe('TimesheetEntryModal editable footer', () => {
  it('keeps the admin save-and-approve path on editable entries', () => {
    const form = baseForm({ isReadOnly: false, canSaveAndApprove: true, user: { role: 'admin' } });
    renderModal(form);

    fireEvent.click(screen.getByRole('button', { name: /Duyệt & Lưu/ }));

    expect(form.handleSaveAndApprove).toHaveBeenCalledTimes(1);
    expect(form.handleApprove).not.toHaveBeenCalled();
  });
});

describe('TimesheetEntryModal rejection reason', () => {
  // Regression (PAYSUB-149): a bulk-rejected entry carries its mandatory
  // rejection_reason, but the read-only drawer never rendered it — viewers
  // could not tell why the ca was rejected.
  it('shows the rejection reason in the read-only drawer', () => {
    renderModal(
      baseForm({ statusBadge: { label: 'Đã loại', cls: 'bg-red-100 text-red-800 border border-red-200' } }),
      { ...entry, status: 'rejected', rejection_reason: 'QA batch C3 01/12 - kiem tra' },
    );

    expect(screen.getByText('Lý do loại')).toBeInTheDocument();
    expect(screen.getByText('QA batch C3 01/12 - kiem tra')).toBeInTheDocument();
  });

  it('shows no rejection block on a non-rejected entry', () => {
    renderModal(baseForm());

    expect(screen.queryByText('Lý do loại')).not.toBeInTheDocument();
  });
});
