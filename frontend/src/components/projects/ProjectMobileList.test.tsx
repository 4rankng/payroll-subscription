import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Project } from "@/types/api/project.types";
import { ProjectMobileList } from "./ProjectMobileList";

const project = {
  id: 42,
  name: "Dự án thử nghiệm",
  code: "DA-42",
  employee_count: 5,
} as Project;

describe("ProjectMobileList", () => {
  it("keeps the optional project-scoped timesheet action separate from details", () => {
    const onRowClick = vi.fn();
    const onTimesheet = vi.fn();

    render(
      <ProjectMobileList
        projects={[project]}
        onRowClick={onRowClick}
        onTimesheet={onTimesheet}
      />,
    );

    const timesheetButton = screen.getByRole("button", { name: /bảng công dự án/i });
    // PAYSUB-131: dense rows carry no 44px minimum (owner ruling 29/11).
    expect(timesheetButton).toHaveClass("h-8");

    fireEvent.click(timesheetButton);

    expect(onTimesheet).toHaveBeenCalledWith(project);
    expect(onRowClick).not.toHaveBeenCalled();

    fireEvent.keyDown(timesheetButton, { key: " " });
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("opens project details from the card body (PAYSUB-60)", () => {
    const onRowClick = vi.fn();
    const onTimesheet = vi.fn();

    render(
      <ProjectMobileList
        projects={[project]}
        onRowClick={onRowClick}
        onTimesheet={onTimesheet}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /xem chi tiết dự án/i }));
    expect(onRowClick).toHaveBeenCalledWith(project);
    expect(onTimesheet).not.toHaveBeenCalled();
  });

  it("truncates an oversized secondary code inside the card instead of clipping", () => {
    const longName = "Ngân hàng TMCP Đầu tư và Phát triển Việt Nam - BIDV";
    render(
      <ProjectMobileList
        projects={[{ ...project, name: longName, code: longName } as Project]}
      />,
    );

    const codeSpan = screen.getByText(longName, { selector: "span.font-mono" });
    // 320px contract: the secondary line must shrink and ellipsize within the
    // card; a shrink-0 span overflows the mobile clip wrapper and gets cut off.
    expect(codeSpan).toHaveClass("truncate");
    expect(codeSpan).toHaveClass("min-w-0");
    expect(codeSpan).not.toHaveClass("shrink-0");
    // Never hard-clip: the full value stays reachable through title.
    expect(codeSpan).toHaveAttribute("title", longName);
  });

  it("renders employee counts through formatInt on the dense meta line", () => {
    render(
      <ProjectMobileList
        projects={[
          {
            ...project,
            employee_count: 1716,
            weekly_salary_employee_count: 1200,
            monthly_salary_employee_count: 516,
          } as Project,
        ]}
      />,
    );

    expect(screen.getByText("1.716")).toBeInTheDocument();
    expect(screen.getByText("1.200T")).toBeInTheDocument();
    expect(screen.getByText("516M")).toBeInTheDocument();
  });

  it("renders names wrapped on the 12px dense scale, never clamped", () => {
    const longName = "Xưởng sản xuất vật liệu xây dựng và dịch vụ vận tải Long An";
    render(
      <ProjectMobileList projects={[{ ...project, name: longName } as Project]} />,
    );

    const nameSpan = screen.getByText(longName);
    expect(nameSpan).toHaveClass("text-xs");
    expect(nameSpan).not.toHaveClass("line-clamp-2");
    expect(nameSpan).toHaveClass("break-words");
  });
});
