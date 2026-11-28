import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EmployeeStatistics } from "./EmployeeStatistics";
import type { Employee, PayrollSummary } from "@/types/api/employee.types";

// The LƯƠNG tile semantics are the unit under test — stub the heavy history
// table and pin the count-up animation so numeric tiles render deterministically.
vi.mock("./EmployeeTimesheetHistory", () => ({
  EmployeeTimesheetHistory: () => null,
}));
vi.mock("@/hooks/useCountUp", () => ({
  useCountUp: (value: number) => value,
}));

const renderWithPayroll = (payroll: PayrollSummary) => {
  const employee = {
    id: 28,
    fullname: "Phạm Việt Khang",
    cccd: "031200009999",
    current_projects: [],
    payroll_summary: payroll,
  } satisfies Employee;

  render(
    <EmployeeStatistics
      employee={employee}
      summaryData={undefined}
      summaryLoading={false}
      timesheetData={undefined}
      timesheetLoading={false}
      timesheetFilters={{}}
      onPageChange={() => {}}
      onDateRangeChange={() => {}}
    />
  );
};

const cellFor = (label: string) => {
  const cell = screen.getByText(label).closest("div");
  expect(cell, `stat cell for "${label}" must exist`).not.toBeNull();
  return cell as HTMLElement;
};

describe("EmployeeStatistics LƯƠNG tiles", () => {
  it("shows the paid AMOUNT under 'Tổng thanh toán', not the payment count (PAYSUB-43)", () => {
    renderWithPayroll({
      total_payroll_payments: 35,
      total_earnings_vnd: 8299500,
      avg_weekly_earnings_vnd: 2074875,
      last_payment_date: "2025-10-30",
    });

    const total = cellFor("Tổng thanh toán");
    expect(total.textContent).toContain("8.299.500");
    expect(total.textContent).toContain("₫");
    expect(total.textContent).not.toContain("35");
  });

  it("shows the payment count under its own 'Số lần trả lương' label", () => {
    renderWithPayroll({
      total_payroll_payments: 35,
      total_earnings_vnd: 8299500,
      avg_weekly_earnings_vnd: 2074875,
      last_payment_date: "2025-10-30",
    });

    const count = cellFor("Số lần trả lương");
    expect(count.textContent).toContain("35");
    expect(count.textContent).not.toContain("₫");
  });

  it("keeps money and count distinguishable for a zero-history employee", () => {
    renderWithPayroll({
      total_payroll_payments: 0,
      total_earnings_vnd: 0,
      avg_weekly_earnings_vnd: 0,
      last_payment_date: "",
    });

    const total = cellFor("Tổng thanh toán");
    expect(total.textContent).toContain("₫");
    expect(cellFor("Số lần trả lương").textContent).toContain("0");
    expect(cellFor("Trả gần nhất").textContent).toContain("Chưa có");
  });
});
