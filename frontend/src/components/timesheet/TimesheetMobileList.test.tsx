import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Timesheet } from "@/types/api/timesheet.types";
import { TimesheetMobileList } from "./TimesheetMobileList";

const mocks = vi.hoisted(() => ({
  useTimesheetContext: vi.fn(),
}));

vi.mock("./TimesheetContext", () => ({
  useTimesheetContext: mocks.useTimesheetContext,
}));

vi.mock("./components/TimesheetEntryModal", () => ({
  TimesheetEntryModal: () => null,
}));

const entryA = {
  id: 1,
  employee_id: 7,
  employeeName: "Nguyễn Văn An",
  employeeCode: "NV7",
  date: "2026-11-28",
  project_id: 3,
  projectName: "Dự án Alpha",
  paytype: "day_rate",
  hours_worked: 8,
  amount: 500_000,
  status: "approved",
  payment_status: "paid",
} as unknown as Timesheet;

const entryB = {
  ...entryA,
  id: 2,
  project_id: 4,
  projectName: "Dự án Beta",
  hours_worked: 4,
  amount: 250_000,
} as unknown as Timesheet;

describe("TimesheetMobileList dense rows", () => {
  beforeEach(() => {
    mocks.useTimesheetContext.mockReturnValue({
      state: {
        timesheets: [entryA, entryB],
        isLoading: false,
        pagination: null,
      },
      actions: { canDelete: false },
    });
  });

  it("renders the group on the 11–12px dense scale with the project meta reachable via title", () => {
    render(<TimesheetMobileList />);

    const name = screen.getByText("Nguyễn Văn An");
    expect(name).toHaveClass("text-xs");
    expect(name).not.toHaveClass("text-sm");

    const projectMeta = screen.getByTitle("Dự án Alpha +1");
    expect(projectMeta).toHaveClass("truncate");
    expect(projectMeta.parentElement).toHaveClass("text-[11px]");
  });

  it("keeps entry details openable and dense inside an expanded group", () => {
    render(<TimesheetMobileList />);

    fireEvent.click(screen.getByText("Nguyễn Văn An").closest('[role="button"]')!);

    const alphaRow = screen.getByText("Dự án Alpha");
    expect(alphaRow).toHaveClass("text-[11px]");
    expect(alphaRow).toHaveAttribute("title", "Dự án Alpha");
    expect(screen.getByText("Dự án Beta")).toBeInTheDocument();
  });
});
