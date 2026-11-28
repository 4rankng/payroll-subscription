import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddEmployeesToProject } from "./AddEmployeesToProject";
import type { Project } from "@/types/api/project.types";

const getProjectEmployeesMock = vi.fn();

vi.mock("@/hooks/useBreakpoint", () => ({ useIsMobile: () => false }));

vi.mock("@/services/api/project-employee.service", () => ({
  projectEmployeeService: {
    getProjectEmployees: (...args: unknown[]) => getProjectEmployeesMock(...args),
  },
}));

// Server-side filter stands in for the backend: the hook receives the search
// term and narrows the pool exactly like GET /employees?search= would.
const employeesMock = vi.hoisted(() => ({
  rows: [] as Array<{ id: number; fullname: string; cccd: string; employee_code: string }>,
}));
vi.mock("@/hooks/api/useEmployees", () => ({
  useEmployees: (filters?: { search?: string }) => {
    const search = (filters?.search ?? "").trim().toLowerCase();
    const rows = search
      ? employeesMock.rows.filter((row) =>
          [row.fullname, row.cccd, row.employee_code].some((v) =>
            v.toLowerCase().includes(search),
          ),
        )
      : employeesMock.rows;
    return { data: { data: rows }, isLoading: false };
  },
}));

vi.mock("@/hooks/api/useProjectEmployees", () => ({
  useAssignEmployeeToProject: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/hooks/api/usePayRates", () => ({
  useCurrentPayRate: () => ({
    data: { rates: { "phổ thông": { "ngày thường": { "ca ngày": 37000 } } } },
  }),
}));

vi.mock("@/hooks/useModalNavigation", () => ({
  useProjectModals: () => ({ openProjectDetails: vi.fn() }),
}));

vi.mock("@/components/ui/sonner", () => ({ toast: vi.fn() }));

// Row-level stub: this suite is about which employees reach the table.
vi.mock("@/components/ui/data-table", () => ({
  DataTable: ({ data }: { data: Array<{ id: number; fullname: string }> }) => (
    <table>
      <tbody>
        {data.map((row) => (
          <tr key={row.id}>
            <td>{row.fullname}</td>
          </tr>
        ))}
      </tbody>
    </table>
  ),
}));

const project = {
  id: 82,
  name: "QA-D1-2811",
  status: "active",
  is_flexible: false,
} satisfies Partial<Project> as Project;

const SEARCH_PLACEHOLDER = "Tìm theo tên, CCCD hoặc mã nhân viên";

describe("AddEmployeesToProject — search (PAYSUB-52)", () => {
  beforeEach(() => {
    getProjectEmployeesMock.mockReset();
    getProjectEmployeesMock.mockResolvedValue({ data: [] });
    employeesMock.rows = [
      { id: 1, fullname: "Nguyễn Công Mạnh", cccd: "031099006684", employee_code: "NV001" },
      { id: 2, fullname: "Trần Đình Bình", cccd: "031078006773", employee_code: "NV002" },
    ];
  });

  it("renders a visible search input and narrows the pool as the user types", async () => {
    render(<AddEmployeesToProject project={project} />);

    const input = await screen.findByPlaceholderText(SEARCH_PLACEHOLDER);
    expect(input).toBeVisible();
    expect(screen.getByText("Nguyễn Công Mạnh")).toBeInTheDocument();
    expect(screen.getByText("Trần Đình Bình")).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "Bình" } });

    await waitFor(
      () => {
        expect(screen.queryByText("Nguyễn Công Mạnh")).not.toBeInTheDocument();
      },
      { timeout: 3000 },
    );
    expect(screen.getByText("Trần Đình Bình")).toBeInTheDocument();
  });

  it("shows a no-results message when the search misses", async () => {
    render(<AddEmployeesToProject project={project} />);

    const input = await screen.findByPlaceholderText(SEARCH_PLACEHOLDER);
    fireEvent.change(input, { target: { value: "zzz" } });

    await waitFor(
      () => {
        expect(screen.getByText('Không có kết quả nào cho "zzz"')).toBeInTheDocument();
      },
      { timeout: 3000 },
    );
  });
});
