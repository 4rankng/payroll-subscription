import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { ProjectEmployeesList } from "./ProjectEmployeesList";
import type { ProjectEmployeeAssignment } from "@/types/api/project-employee.types";
import type { Project } from "@/types/api/project.types";

const updateAssignmentMock = vi.fn();
const changeScheduleMock = vi.fn();
const toastMock = vi.fn();

vi.mock("@/hooks/api/useProjectEmployees", () => ({
  useUpdateEmployeeProjectAssignment: () => ({
    mutateAsync: updateAssignmentMock,
    isPending: false,
  }),
  useChangePaymentSchedule: () => ({
    mutateAsync: changeScheduleMock,
    isPending: false,
  }),
}));

vi.mock("./CheckInToggle", () => ({
  CheckInToggle: () => null,
}));

vi.mock("@/hooks/api/usePayRates", () => ({
  useCurrentPayRate: () => ({
    data: { rates: { "phổ thông": {}, "công nhân": {} } },
  }),
}));

vi.mock("@/lib/permissions", () => ({
  canPartnerManageProject: () => true,
}));

vi.mock("@/components/ui/sonner", () => ({
  toast: (...args: unknown[]) => toastMock(...(args as [])),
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
    <select value={value} onChange={(e) => onValueChange?.(e.target.value)}>
      {children}
    </select>
  ),
  SelectTrigger: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children?: ReactNode }) => (
    <option value={value}>{children}</option>
  ),
}));

// Plain dialog stubs: both dialogs render at once, assertions target text.
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogDescription: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const managementMock = vi.hoisted(() => ({ value: vi.fn() }));
vi.mock("@/hooks/business/useProjectEmployeeManagement", () => ({
  useProjectEmployeeManagement: (args: unknown) => managementMock.value(args),
}));

const project = {
  id: 82,
  name: "QA-D1-2811",
  status: "active",
  is_flexible: false,
} satisfies Partial<Project> as Project;

const assignment = {
  id: 3,
  project_id: 82,
  employee_id: 5,
  employee_name: "Nguyễn Văn A",
  employee_cccd: "012345678901",
  employee_code: "NV005",
  position: "phổ thông",
  start_date: "2026-01-05T00:00:00Z",
  last_date: null,
  status: "active",
  created_by: 1,
  created_at: "2026-01-05T00:00:00Z",
  updated_at: "2026-01-05T00:00:00Z",
  meta: { canRemove: true, canCancel: false },
} satisfies ProjectEmployeeAssignment & {
  meta: { canRemove: boolean; canCancel: boolean };
};

function mockManagement() {
  managementMock.value.mockReturnValue({
    employees: [assignment],
    totalCount: 1,
    totalPages: 1,
    isLoading: false,
    isRemoving: false,
    error: null,
    errorMessage: null,
    removeEmployee: vi.fn(),
    isEmpty: false,
    getAssignmentMeta: () => assignment.meta,
  });
}

describe("ProjectEmployeesList — Sửa assignment", () => {
  beforeEach(() => {
    updateAssignmentMock.mockReset();
    updateAssignmentMock.mockResolvedValue({});
    changeScheduleMock.mockReset();
    changeScheduleMock.mockResolvedValue({});
    toastMock.mockReset();
    mockManagement();
  });

  it("opens the edit dialog prefilled from the assignment row", () => {
    render(<ProjectEmployeesList project={project} />);

    fireEvent.click(screen.getByRole("button", { name: "Sửa" }));

    expect(screen.getByText("Sửa phân công")).toBeInTheDocument();
    expect(screen.getByDisplayValue("phổ thông")).toBeInTheDocument();
    expect(screen.getByDisplayValue("2026-01-05")).toBeInTheDocument();
    // Gỡ stays available next to Sửa.
    expect(screen.getByRole("button", { name: "Gỡ" })).toBeInTheDocument();
  });

  it("saves position and start date through the assignment update mutation", async () => {
    render(<ProjectEmployeesList project={project} />);

    fireEvent.click(screen.getByRole("button", { name: "Sửa" }));
    fireEvent.change(screen.getAllByRole("combobox")[0], {
      target: { value: "công nhân" },
    });
    fireEvent.change(screen.getByDisplayValue("2026-01-05"), {
      target: { value: "2026-02-01" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    expect(updateAssignmentMock).toHaveBeenCalledTimes(1);
    expect(updateAssignmentMock).toHaveBeenCalledWith({
      employeeId: 5,
      data: {
        project_id: 82,
        assignment_id: 3,
        position: "công nhân",
        start_date: "2026-02-01",
      },
    });
    await waitFor(() => {
      expect(toastMock).toHaveBeenCalled();
    });
  });

  it("saves a payment cycle change through the schedule mutation", async () => {
    render(<ProjectEmployeesList project={project} />);

    fireEvent.click(screen.getByRole("button", { name: "Sửa" }));
    fireEvent.change(screen.getAllByRole("combobox")[1], {
      target: { value: "monthly" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    expect(updateAssignmentMock).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(changeScheduleMock).toHaveBeenCalledWith({
        assignmentId: 3,
        data: { new_schedule: "monthly" },
      });
    });
  });

  it("leaves the payment cycle alone when it is unchanged", async () => {
    render(<ProjectEmployeesList project={project} />);

    fireEvent.click(screen.getByRole("button", { name: "Sửa" }));
    fireEvent.click(screen.getByRole("button", { name: "Lưu thay đổi" }));

    await waitFor(() => {
      expect(toastMock).toHaveBeenCalled();
    });
    expect(changeScheduleMock).not.toHaveBeenCalled();
  });

  it("lists the payrate positions plus the assignment's current position", () => {
    const orphanAssignment = {
      ...assignment,
      position: "vị trí cũ không còn trong bảng lương",
    };
    managementMock.value.mockReturnValue({
      employees: [orphanAssignment],
      totalCount: 1,
      totalPages: 1,
      isLoading: false,
      isRemoving: false,
      error: null,
      errorMessage: null,
      removeEmployee: vi.fn(),
      isEmpty: false,
      getAssignmentMeta: () => orphanAssignment.meta,
    });

    render(<ProjectEmployeesList project={project} />);

    fireEvent.click(screen.getByRole("button", { name: "Sửa" }));

    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toContain("vị trí cũ không còn trong bảng lương");
    expect(options).toContain("phổ thông");
    expect(options).toContain("công nhân");
  });
});
