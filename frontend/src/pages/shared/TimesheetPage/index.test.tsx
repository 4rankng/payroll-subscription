import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import TimesheetPage from "./index";

// Header contract: the 'NV' badge counts DISTINCT EMPLOYEES under the active
// filters (grouped-response pagination, same source as the footer), never the
// loaded timesheet rows. With 3 rows across 2 employees the badge must read
// '2 NV' — printing the row count mislabels bảng công as nhân viên.
const mocks = vi.hoisted(() => ({
  management: {
    timesheets: [
      { id: 1, hours_worked: 8, amount: 296_000, status: "approved" },
      { id: 2, hours_worked: 8, amount: 296_000, status: "approved" },
      { id: 3, hours_worked: 8, amount: 296_000, status: "approved" },
    ],
    paginationInfo: { page: 1, pageSize: 20, totalPages: 1, totalRecords: 2 },
    projects: [],
    selectedMonth: "2026-11",
    setSelectedMonth: vi.fn(),
    selectedProject: "all",
    setSelectedProject: vi.fn(),
    selectedEmployee: "all",
    setSelectedEmployee: vi.fn(),
    statusFilter: "all",
    setStatusFilter: vi.fn(),
    searchTerm: "",
    setSearchTerm: vi.fn(),
    isLoading: false,
    handleEdit: vi.fn(),
    handleDelete: vi.fn(),
    handleBulkApprove: vi.fn(),
    handleBulkReject: vi.fn(),
    handleExportExcel: vi.fn(),
  },
  auth: { role: "admin" as string },
}));

vi.mock("@/hooks/timesheet/useTimesheetManagement", () => ({
  useTimesheetManagement: () => mocks.management,
}));
vi.mock("@/hooks/useTimesheetStatsConfig", () => ({
  useTimesheetStatsConfig: () => ({ summary: null }),
}));
vi.mock("@/hooks/api/useTimesheets", () => ({
  useTimesheetSummary: () => ({ data: undefined, refetch: vi.fn() }),
  useApproveAllTimesheets: () => ({ mutateAsync: vi.fn() }),
  useResetAllTimesheets: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/hooks/useModalNavigation", () => ({
  useTimesheetModals: () => ({ openTimesheetEntry: vi.fn() }),
  useModalNavigation: () => ({ openModal: vi.fn() }),
}));
vi.mock("@/contexts", () => ({
  useAuth: () => ({ user: mocks.auth }),
}));
vi.mock("@/hooks/useBreakpoint", () => ({
  useIsMobile: () => false,
}));
vi.mock("@/components/timesheet/TimesheetContext", () => ({
  TimesheetProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/timesheet/TimesheetFilters", () => ({ TimesheetFilters: () => null }));
vi.mock("@/components/timesheet/TimesheetMonthSelector", () => ({
  TimesheetMonthSelector: () => null,
}));
vi.mock("@/components/timesheet/TimesheetListTable", () => ({ TimesheetListTable: () => null }));
vi.mock("@/components/timesheet/TimesheetMobileList", () => ({ TimesheetMobileList: () => null }));
vi.mock("@/components/timesheet/TimesheetEmptyState", () => ({ TimesheetEmptyState: () => null }));
vi.mock("@/components/timesheet/ChuyenLoDialog", () => ({ ChuyenLoDialog: () => null }));
vi.mock("@/components/timesheet/NhapKQDialog", () => ({ NhapKQDialog: () => null }));
vi.mock("@/components/timesheet/BCCUploadModal", () => ({ BCCUploadModal: () => null }));
vi.mock("@/components/timesheet/UploadHistorySheet", () => ({ UploadHistorySheet: () => null }));
vi.mock("@/components/timesheet/RejectUnpaidTimesheetsDialog", () => ({
  RejectUnpaidTimesheetsDialog: () => null,
}));
vi.mock("@/components/billing/TransferUploadPanel", () => ({ TransferUploadPanel: () => null }));

describe("TimesheetPage header employee count", () => {
  it("shows the distinct-employee total, not the loaded timesheet row count", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TimesheetPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText("2 NV")).toBeInTheDocument();
    expect(screen.queryByText("3 NV")).not.toBeInTheDocument();
  });
});

// PAYSUB-145: "Nhập KQ chuyển lô" must never appear for Giám đốc — casbin
// denies POST /billing/uploads for giamdoc and the entry point used to submit
// into a silent 403. Kế toán/quản lý keep the action.
describe("TimesheetPage Nhập KQ chuyển lô gate", () => {
  const renderPageAndOpenActions = () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <TimesheetPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Tác vụ khác" }), { key: "Enter" });
  };

  it("hides the upload action from Giám đốc", () => {
    mocks.auth.role = "giamdoc";
    renderPageAndOpenActions();

    expect(screen.queryByText("Nhập KQ chuyển lô")).not.toBeInTheDocument();
  });

  it("keeps the upload action for Kế toán", () => {
    mocks.auth.role = "ketoan";
    renderPageAndOpenActions();

    expect(screen.getByText("Nhập KQ chuyển lô")).toBeInTheDocument();
  });
});
