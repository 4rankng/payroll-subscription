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

describe("TimesheetMobileList sticky day sections", () => {
  it("keeps every card of a day inside the sticky date header's containing block", () => {
    const entrySameDay = {
      ...entryA,
      id: 3,
      employee_id: 8,
      employeeName: "Trần Thị Bình",
    } as unknown as Timesheet;
    const entryNextDay = {
      ...entryA,
      id: 4,
      employee_id: 9,
      employeeName: "Lê Văn Cường",
      date: "2026-11-27",
    } as unknown as Timesheet;

    mocks.useTimesheetContext.mockReturnValue({
      state: {
        timesheets: [entryA, entrySameDay, entryNextDay],
        isLoading: false,
        pagination: null,
      },
      actions: { canDelete: false },
    });

    const { container } = render(<TimesheetMobileList />);

    // Two date runs (the list sorts date-first) -> two day sections.
    const sections = container.querySelectorAll("section");
    expect(sections).toHaveLength(2);

    // The sticky header belongs to the day section, not to a single card, so it
    // can stay pinned while any of the day's cards scroll under it.
    const [laterDay, earlierDay] = sections;
    const stickyHeader = laterDay.querySelector(".sticky");
    expect(stickyHeader).not.toBeNull();
    expect(stickyHeader).toHaveClass("top-0");
    expect(stickyHeader!.textContent).toBeTruthy();

    expect(laterDay).toContainElement(screen.getByText("Nguyễn Văn An"));
    expect(laterDay).toContainElement(screen.getByText("Trần Thị Bình"));
    expect(laterDay).not.toContainElement(screen.getByText("Lê Văn Cường"));
    expect(earlierDay).toContainElement(screen.getByText("Lê Văn Cường"));
    expect(earlierDay.querySelectorAll(".sticky")).toHaveLength(1);
  });
});
