import { describe, expect, it } from "vitest";
import { groupTimesheetsByDay } from "./timesheetGrouping";
import type { EmployeeTimesheetEntry } from "@/types/api/auth.types";

const entry = (over: Partial<EmployeeTimesheetEntry>): EmployeeTimesheetEntry => ({
  id: 1,
  date: "2026-11-24",
  project: { id: 1, name: "QA-D1-2811", code: "QAD12811", client_name: "" },
  hours_worked: 8,
  amount: 296000,
  timesheet_status: "approved",
  payment_status: "unpaid",
  paid_amount: 0,
  payment_date: null,
  approved_at: null,
  approved_by: null,
  created_at: "",
  ...over,
});

describe("groupTimesheetsByDay", () => {
  it("carries rejected state and reasons onto a fully rejected day", () => {
    const days = groupTimesheetsByDay([
      entry({ id: 1, timesheet_status: "rejected", rejection_reason: "QA E6 ly do" }),
      entry({ id: 2, date: "2026-11-28" }),
    ]);

    const rejectedDay = days.find((day) => day.date === "2026-11-24");
    expect(rejectedDay).toMatchObject({ rejectedCount: 1, allRejected: true });
    expect(rejectedDay?.rejectionReasons).toEqual(["QA E6 ly do"]);

    const plainDay = days.find((day) => day.date === "2026-11-28");
    expect(plainDay).toMatchObject({ rejectedCount: 0, allRejected: false });
    expect(plainDay?.rejectionReasons).toEqual([]);
  });

  it("does not mark a mixed day as all rejected", () => {
    const days = groupTimesheetsByDay([
      entry({ id: 1, timesheet_status: "rejected", rejection_reason: "r1" }),
      entry({ id: 2 }),
    ]);

    expect(days).toHaveLength(1);
    expect(days[0]).toMatchObject({ rejectedCount: 1, allRejected: false });
    expect(days[0].rejectionReasons).toEqual(["r1"]);
  });
});
