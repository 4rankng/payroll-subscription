import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEmployeeTimesheetsInfinite } from "@/hooks/api/useEmployeePortal";
import { useSettingByKey } from "@/hooks/api/useSettings";
import EmployeePage from ".";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ logout: vi.fn() }) }));
vi.mock("@/hooks/api/useEmployeePortal", () => ({
  useEmployeeProfile: () => ({ data: { id: 1, fullname: "Nguyễn An" }, isLoading: false }),
  useEmployeeTimesheetsInfinite: vi.fn(),
  useUpdateEmployeePassword: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/api/useSettings", () => ({ useSettingByKey: vi.fn() }));
vi.mock("@/hooks/api/useNotifications", () => ({ useUnreadNotifications: () => ({ data: { count: 0 } }) }));
vi.mock("@/hooks/use-infinite-scroll", () => ({ useInfiniteScroll: () => ({ observerRef: vi.fn() }) }));
vi.mock("@/components/employees/EmployeeMobileShell", () => ({ EmployeeMobileShell: ({ children, canopy }: { children: ReactNode; canopy?: ReactNode }) => <>{canopy}{children}</> }));
vi.mock("@/components/employees/EmployeeBankInfoCard", () => ({ EmployeeBankInfoCard: () => null }));
vi.mock("@/components/employees/ChangePasswordSheet", () => ({ ChangePasswordSheet: () => null }));
vi.mock("@/components/notifications/NotificationSheet", () => ({ NotificationSheet: () => null }));

const refetchTimesheets = vi.fn();
const refetchSetting = vi.fn();
const timesheetQuery = {
  data: { pages: [{ data: [], pagination: { totalRecords: 0 } }] },
  isLoading: false,
  isError: false,
  isFetching: false,
  isFetchingNextPage: false,
  hasNextPage: false,
  refetch: refetchTimesheets,
  fetchNextPage: vi.fn(),
};
const settingQuery = { data: { value: "0.7" }, isLoading: false, isError: false, isFetching: false, refetch: refetchSetting };

describe("EmployeePage data recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useEmployeeTimesheetsInfinite).mockReturnValue(timesheetQuery as unknown as ReturnType<typeof useEmployeeTimesheetsInfinite>);
    vi.mocked(useSettingByKey).mockReturnValue(settingQuery as unknown as ReturnType<typeof useSettingByKey>);
  });

  it("shows the recovery state when the timesheet query fails", () => {
    vi.mocked(useEmployeeTimesheetsInfinite).mockReturnValue({ ...timesheetQuery, data: undefined, isError: true } as unknown as ReturnType<typeof useEmployeeTimesheetsInfinite>);
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><EmployeePage /></MemoryRouter></QueryClientProvider>);

    expect(screen.getByRole("alert")).toHaveTextContent("Chưa tải được bảng công");
    expect(screen.queryByText("Chưa có bảng công")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ẩn số tiền" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Xem tháng trước" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Tải lại" }));
    expect(refetchTimesheets).toHaveBeenCalledOnce();
    expect(refetchSetting).toHaveBeenCalledOnce();
  });

  it("keeps the timesheet panel normal when only the payment setting fails", () => {
    vi.mocked(useSettingByKey).mockReturnValue({ ...settingQuery, data: undefined, isError: true } as unknown as ReturnType<typeof useSettingByKey>);
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><EmployeePage /></MemoryRouter></QueryClientProvider>);

    // A missing/failed bulk_transfer_payment_percentage defaults the wallet
    // percentage to 0 — it must not surface as a timesheet fetch failure.
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("Chưa tải được bảng công")).not.toBeInTheDocument();
    expect(screen.getByText("Chưa có bảng công")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ẩn số tiền" })).toBeInTheDocument();
    // Recovery UI belongs to timesheet failures only: no retry offer, no spurious refetches.
    expect(screen.queryByRole("button", { name: "Tải lại" })).not.toBeInTheDocument();
    expect(refetchTimesheets).not.toHaveBeenCalled();
    expect(refetchSetting).not.toHaveBeenCalled();
  });

  it("shows an empty month only after both dependencies succeed", () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><EmployeePage /></MemoryRouter></QueryClientProvider>);
    expect(screen.getByText("Chưa có bảng công")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ẩn số tiền" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
