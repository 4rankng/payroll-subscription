import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserStatsCards } from "./UserStatsCards";
import UsersPageMobile from "@/pages/mobile/admin/UsersPage";

const mocks = vi.hoisted(() => ({
  role: "admin",
  summary: {
    total_users: 1790,
    total_admins: 2,
    total_partners: 29,
    total_ketoans: 1,
    total_giamdocs: 1,
    total_employees: 1757,
    recent_logins_today: 5,
  },
  query: {
    data: undefined as unknown,
    users: [] as unknown[],
    error: undefined as unknown,
    isError: false,
    isLoading: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    hasMore: false,
    hasNextPage: false,
    refetch: vi.fn(),
    fetchNextPage: vi.fn(),
  },
}));

vi.mock("@/contexts", () => ({
  useAuth: () => ({ user: { role: mocks.role } }),
}));
vi.mock("@/hooks/api/useUsers", () => ({
  useUsersSummary: () => ({ data: mocks.summary, isLoading: false, error: false }),
  useResetPassword: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/hooks/users/useUserDataInfinite", () => ({
  useUserDataInfinite: () => mocks.query,
}));
vi.mock("@/hooks/users/useUserExport", () => ({
  useUserExport: () => ({ exportUsers: vi.fn(), isExporting: false }),
}));
vi.mock("@/hooks/api/useProjects", () => ({ useAllProjects: () => ({ data: [] }) }));
vi.mock("@/hooks/useModalNavigation", () => ({
  useUserModals: () => ({ openUserDetails: vi.fn(), openAddUser: vi.fn() }),
}));
vi.mock("@/hooks/use-infinite-scroll", () => ({
  useInfiniteScroll: () => ({ observerRef: { current: null } }),
}));
vi.mock("@/components/users/UserPageHeader", () => ({
  UserPageHeader: () => <h1>Người dùng</h1>,
}));
vi.mock("@/components/users/UserFiltersBar", () => ({ UserFiltersBar: () => null }));
vi.mock("@/components/ui/responsive-table", () => ({
  ResponsiveTable: ({ data }: { data: unknown[] }) => <div>{data.length}</div>,
}));
vi.mock("@/config/user-table-columns", () => ({
  createUserColumns: () => [],
}));
vi.mock("@/config/user-table-mobile", () => ({
  createUserMobileConfig: () => ({}),
}));
vi.mock("@/components/users/UserMobileList", () => ({
  UserMobileList: ({ users }: { users: unknown[] }) => <div>{users.length}</div>,
}));
vi.mock("@/components/shared/MobilePageHeader", () => ({
  MobilePageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("@/components/shared/MobileSearchInput", () => ({
  MobileSearchInput: () => <input aria-label="Tìm kiếm" readOnly />,
}));

describe("UserStatsCards admin card visibility", () => {
  beforeEach(() => {
    mocks.role = "admin";
    mocks.query = { ...mocks.query, users: [], isError: false, isLoading: false };
  });

  it("keeps the Quản trị viên card and a six-column grid for admin", () => {
    const { container } = render(<UserStatsCards stats={mocks.summary} />);
    expect(screen.getByText("Quản trị viên")).toBeInTheDocument();
    expect(screen.getByText("Tổng")).toBeInTheDocument();
    const grid = container.querySelector("div.grid");
    expect(grid?.className).toContain("lg:grid-cols-6");
  });

  it("drops the Quản trị viên card and refits a five-column grid for giamdoc", () => {
    mocks.role = "giamdoc";
    const { container } = render(<UserStatsCards stats={mocks.summary} />);
    expect(screen.queryByText("Quản trị viên")).not.toBeInTheDocument();
    expect(screen.getByText("Tổng")).toBeInTheDocument();
    expect(screen.getByText("Quản lý")).toBeInTheDocument();
    expect(screen.getByText("Kế toán")).toBeInTheDocument();
    expect(screen.getByText("Giám đốc")).toBeInTheDocument();
    expect(screen.getByText("Nhân viên")).toBeInTheDocument();
    const grid = container.querySelector("div.grid");
    expect(grid?.className).toContain("lg:grid-cols-5");
    expect(grid?.className).not.toContain("lg:grid-cols-6");
  });

  it("keeps the Quản trị strip cell for admin on mobile", () => {
    const { container } = render(
      <MemoryRouter>
        <UsersPageMobile />
      </MemoryRouter>,
    );
    expect(screen.getByText("Quản trị")).toBeInTheDocument();
    const strip = container.querySelector("div[style]");
    expect(strip?.childElementCount).toBe(6);
  });

  it("drops the Quản trị strip cell for giamdoc on mobile", () => {
    mocks.role = "giamdoc";
    const { container } = render(
      <MemoryRouter>
        <UsersPageMobile />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Quản trị")).not.toBeInTheDocument();
    expect(screen.getByText("Tổng")).toBeInTheDocument();
    const strip = container.querySelector("div[style]");
    expect(strip?.childElementCount).toBe(5);
  });
});
