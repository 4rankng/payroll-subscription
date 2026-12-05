import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import EmployeesPage from "./index";

const perms = vi.hoisted(() => ({ canClaim: false, canManage: false }));

const employees = [
  { id: 101, fullname: "Nguyễn Văn A" },
  { id: 102, fullname: "Trần Thị B" },
];

vi.mock("@/hooks/partner-employees/usePartnerEmployeesData", () => ({
  usePartnerEmployeesData: () => ({
    employees,
    pagination: { page: 1, pageSize: 20, totalPages: 1, totalRecords: 2 },
    isLoading: false,
    error: null,
    refetch: vi.fn(),
    searchEmployees: vi.fn(),
    searchTerm: "",
    projectId: null,
    filterByProject: vi.fn(),
    statusFilter: undefined,
    month: undefined,
    updateStatusFilter: vi.fn(),
    updateMonth: vi.fn(),
    clearAllFilters: vi.fn(),
    handlePageChange: vi.fn(),
    handlePageSizeChange: vi.fn(),
    sortBy: "created_at",
    sortOrder: "desc",
    handleSortChange: vi.fn(),
    claimPending: false,
    releasePending: false,
    removePending: false,
    claimedProjects: [],
    claimableProjects: [],
    handleClaim: vi.fn(),
    handleClaimProject: vi.fn(),
    handleReleaseProject: vi.fn(),
    handleRemoveEmployee: vi.fn(),
    releaseProjectTarget: null,
    setReleaseProjectTarget: vi.fn(),
    removeTarget: null,
    setRemoveTarget: vi.fn(),
  }),
}));
vi.mock("@/hooks/api/useEmployees", () => ({
  useClaimProjectEmployees: () => ({ mutate: vi.fn(), isPending: false }),
  useReleaseProjectEmployees: () => ({ mutate: vi.fn(), isPending: false }),
  useRequestEmployeeAccess: () => ({ mutate: vi.fn(), isPending: false }),
  useRevokeEmployeeAccess: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/contexts", () => ({
  useAuth: () => ({ user: { id: 1, role: perms.canClaim ? "quanly" : "giamdoc" } }),
}));
vi.mock("@/lib/permissions", () => ({
  canClaimEmployee: () => perms.canClaim,
  canPartnerManageProject: () => perms.canManage,
}));
vi.mock("@/hooks/useModalNavigation", () => ({
  useEmployeeModals: () => ({ openEmployeeDetails: vi.fn(), openAddEmployee: vi.fn() }),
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
vi.mock("@/components/ui/responsive-table", () => ({
  ResponsiveTable: () => null,
}));
vi.mock("@/components/shared/PageHeader", () => ({
  PageHeader: () => <div />,
}));

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/employees"]}>
      <EmployeesPage />
    </MemoryRouter>,
  );

afterEach(() => {
  perms.canClaim = false;
  perms.canManage = false;
});

describe("EmployeesPage pool toggle (PAYSUB-144)", () => {
  it("hides the Nhân viên của tôi / Tất cả NV toggle for ketoan/giamdoc and still renders the full list", () => {
    perms.canClaim = false;
    renderPage();

    expect(screen.queryByText("Nhân viên của tôi")).not.toBeInTheDocument();
    expect(screen.queryByText("Tất cả NV")).not.toBeInTheDocument();
    // The page is not blank: the panel header and record count still render.
    expect(screen.getByText("Danh sách nhân sự")).toBeInTheDocument();
    expect(screen.getByText("2 người")).toBeInTheDocument();
  });

  it("keeps the toggle for claim-capable roles (quanly)", () => {
    perms.canClaim = true;
    renderPage();

    expect(screen.getByText("Nhân viên của tôi")).toBeInTheDocument();
    expect(screen.getByText("Tất cả NV")).toBeInTheDocument();
  });
});
