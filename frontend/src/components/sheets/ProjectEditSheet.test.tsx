import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import ProjectEditSheet from "./ProjectEditSheet";
import type { Project } from "@/types/api/project.types";

const updateProjectMock = vi.fn();

vi.mock("@/hooks/api/useProjects", () => ({
  useUpdateProject: () => ({
    mutateAsync: updateProjectMock,
    isPending: false,
  }),
}));

vi.mock("@/lib/auth", () => ({
  authManager: {
    hasRole: () => true,
  },
}));

vi.mock("./templates/SlideSheetTemplate", () => ({
  SlideSheetTemplate: ({
    children,
    footer,
  }: {
    children: ReactNode;
    footer?: ReactNode;
  }) => (
    <div>
      {children}
      {footer}
    </div>
  ),
}));

vi.mock("@/components/projects/OffDaysPicker", () => ({
  OffDaysPicker: () => <div />,
}));

vi.mock("@/components/projects/SalaryPeriodFields", () => ({
  SalaryPeriodFields: () => <div />,
}));

// Native <select> stub so tests can drive Radix Select's onValueChange.
vi.mock("@/components/ui/select", () => ({
  Select: ({
    value,
    onValueChange,
    children,
  }: {
    value?: string;
    onValueChange?: (value: string) => void;
    children: ReactNode;
  }) => (
    <select
      value={value}
      onChange={(e) => onValueChange?.(e.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectItem: ({
    value,
    children,
  }: {
    value: string;
    children?: ReactNode;
  }) => <option value={value}>{children}</option>,
}));

const project = {
  id: 82,
  name: "QA-D1-2811",
  code: "QA",
  description: "",
  client_name: "Khách hàng QA",
  status: "active",
  is_weekly: true,
  is_monthly: false,
  salary_period_from: null,
  salary_period_to: null,
  off_days: 0,
  employee_count: 0,
  weekly_salary_employee_count: 0,
  monthly_salary_employee_count: 0,
  created_by: 1,
  created_at: "2026-11-28T00:00:00Z",
  updated_at: "2026-11-28T00:00:00Z",
} satisfies Project;

describe("ProjectEditSheet", () => {
  beforeEach(() => {
    updateProjectMock.mockReset();
    updateProjectMock.mockResolvedValue({ data: project });
  });

  it("sends the selected status in the update payload so it persists after reload", () => {
    render(<ProjectEditSheet project={project} isOpen onClose={vi.fn()} />);

    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "paused" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    expect(updateProjectMock).toHaveBeenCalledTimes(1);
    expect(updateProjectMock).toHaveBeenCalledWith({
      id: 82,
      data: expect.objectContaining({
        name: "QA-D1-2811",
        client_name: "Khách hàng QA",
        status: "paused",
      }),
    });
  });

  it("keeps the current status when only other fields change", () => {
    render(<ProjectEditSheet project={project} isOpen onClose={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Tên dự án *"), {
      target: { value: "QA-D1-2811 đổi tên" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    expect(updateProjectMock).toHaveBeenCalledWith({
      id: 82,
      data: expect.objectContaining({
        name: "QA-D1-2811 đổi tên",
        status: "active",
      }),
    });
  });
});
