import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import EmployeesPageMobile from "./index";

const mocks = vi.hoisted(() => ({
  mutate: vi.fn(),
  openEmployeeDetails: vi.fn(),
}));

const poolEmployee = {
  id: 101,
  fullname: "Nguyễn Pool",
  is_accessible: false,
};
const managedEmployee = {
  id: 102,
  fullname: "Trần Managed",
  is_accessible: true,
};

vi.mock("@/hooks/partner-employees/usePartnerEmployeesData", () => ({
  usePartnerEmployeesData: () => ({
    employees: [poolEmployee, managedEmployee],
    isLoading: false,
    searchEmployees: vi.fn(),
    clearSearch: vi.fn(),
    searchTerm: "",
    projectId: undefined,
    filterByProject: vi.fn(),
    statusFilter: undefined,
    month: undefined,
    updateStatusFilter: vi.fn(),
    updateMonth: vi.fn(),
    clearAllFilters: vi.fn(),
    sortBy: undefined,
    sortOrder: undefined,
    handleSortChange: vi.fn(),
    pagination: { page: 1, pageSize: 20, totalPages: 1, totalRecords: 2 },
    handlePageChange: vi.fn(),
  }),
}));
vi.mock("@/hooks/api/useEmployees", () => ({
  useEmployeesSummary: () => ({ data: undefined, isLoading: false }),
  useRequestEmployeeAccess: () => ({ mutate: mocks.mutate, isPending: false }),
  useRevokeEmployeeAccess: () => ({ mutate: vi.fn(), isPending: false }),
  useClaimProjectEmployees: () => ({ mutate: vi.fn(), isPending: false }),
  useReleaseProjectEmployees: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/contexts", () => ({
  useAuth: () => ({ user: { id: 1, role: "quanly" } }),
}));
vi.mock("@/hooks/useModalNavigation", () => ({
  useEmployeeModals: () => ({ openEmployeeDetails: mocks.openEmployeeDetails, openAddEmployee: vi.fn() }),
  useModalNavigation: () => ({ openModal: vi.fn() }),
}));
vi.mock("@/components/employees/MissingMobileSection", () => ({
  MissingMobileSection: () => null,
}));
vi.mock("@/hooks/api/useProjects", () => ({
  useAssignableProjects: () => ({ data: { data: [] } }),
}));
vi.mock("@/hooks/api/useProjectClaimPool", () => ({
  useProjectClaimPool: () => ({ data: { data: [] } }),
}));
vi.mock("@/hooks/employees/useEmployeeExport", () => ({
  useEmployeeExport: () => ({ exportEmployees: vi.fn(), isExporting: false }),
}));
vi.mock("@/components/modals/ExportEmployeesModal", () => ({ ExportEmployeesModal: () => null }));
vi.mock("@/components/shared/MobilePageHeader", () => ({
  MobilePageHeader: () => <div />,
}));
vi.mock("@/components/shared/MobileStatStrip", () => ({ MobileStatStrip: () => null }));
vi.mock("@/components/shared/MobileSearchSheet", () => ({
  MobileSearchSheet: () => <div />,
  MobileFilterTrigger: () => <button type="button">Lọc</button>,
}));
vi.mock("@/components/shared/MobilePagination", () => ({ MobilePagination: () => null }));
vi.mock("@/components/employees/MissingBankDetailsSection", () => ({
  MissingBankDetailsSection: () => null,
}));
vi.mock("@/components/employees/EmployeeEmptyStates", () => ({ EmployeeEmptyStates: () => null }));
vi.mock("@/components/ui/searchable-select", () => ({ SearchableSelect: () => null }));
vi.mock("@/components/employees/EmployeeMobileCard", () => ({
  EmployeeMobileCard: ({
    employee,
    onClick,
    action,
  }: {
    employee: { id: number; fullname: string };
    onClick: (e: unknown) => void;
    action?: React.ReactNode;
  }) => (
    <div>
      <button type="button" onClick={() => onClick(employee)}>
        card-{employee.id}
      </button>
      {action}
    </div>
  ),
}));

describe("EmployeesPageMobile partner claim", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Yêu cầu quản lý is a quanly capability — authenticate as quanly.
    localStorage.setItem("userRole", "quanly");
  });

  afterEach(() => {
    localStorage.removeItem("userRole");
  });

  it("pool dùng chung có 'Yêu cầu quản lý' → requestEmployeeAccess rồi mở detail; row managed mở thẳng detail", () => {
    render(
      <MemoryRouter>
        <EmployeesPageMobile />
      </MemoryRouter>,
    );

    const claimButtons = screen.getAllByRole("button", { name: /Yêu cầu quản lý/ });
    expect(claimButtons).toHaveLength(1);

    fireEvent.click(claimButtons[0]);
    expect(mocks.mutate).toHaveBeenCalledWith(101, expect.objectContaining({ onSuccess: expect.any(Function) }));

    fireEvent.click(screen.getByText("card-102"));
    expect(mocks.openEmployeeDetails).toHaveBeenCalledWith("102");
    // Managed row must not claim again
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
  });

  it("mọi dòng trong view có 'Xóa khỏi danh sách của tôi' — kể cả dòng không is_claimed", () => {
    // PAYSUB-134: the remove affordance used to render only on is_claimed
    // rows, so quanly could not remove created/project-visible rows from
    // their own view. Every row of the view carries the action now.
    render(
      <MemoryRouter>
        <EmployeesPageMobile />
      </MemoryRouter>,
    );

    const removeButtons = screen.getAllByRole("button", { name: /Xóa khỏi danh sách của tôi/ });
    expect(removeButtons).toHaveLength(1);
  });
});
