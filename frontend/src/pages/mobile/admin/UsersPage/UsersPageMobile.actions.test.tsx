import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import UsersPageMobile from "./index";

// Header action contract: the compact 390px header keeps both actions working
// and named — the add button is icon-only, so its accessible name carries the
// meaning the visible 'Thêm' label used to.
const mocks = vi.hoisted(() => ({
  exportUsers: vi.fn(),
  openAddUser: vi.fn(),
}));

vi.mock("@/hooks/users/useUserFiltersWithBackend", () => ({
  useUserFiltersWithBackend: () => ({
    search: "",
    setSearch: vi.fn(),
    role: undefined,
    setRole: vi.fn(),
    projectId: undefined,
    setProjectId: vi.fn(),
    sortBy: "created_at",
    sortOrder: "desc",
    onSortChange: vi.fn(),
    filters: { pageSize: 20, sortBy: "created_at", sortOrder: "desc" },
    hasActiveFilters: false,
    clearFilters: vi.fn(),
    setLastLoginToday: vi.fn(),
  }),
}));
vi.mock("@/hooks/users/useUserExport", () => ({
  useUserExport: () => ({ exportUsers: mocks.exportUsers, isExporting: false }),
}));
vi.mock("@/hooks/users/useUserDataInfinite", () => ({
  useUserDataInfinite: () => ({
    users: [],
    isLoading: false,
    error: null,
    hasMore: false,
    isFetchingNextPage: false,
    isFetchNextPageError: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }),
}));
vi.mock("@/hooks/api/useProjects", () => ({ useAllProjects: () => ({ data: [] }) }));
vi.mock("@/hooks/api/useUsers", () => ({
  useUsersSummary: () => ({ data: undefined, isLoading: false }),
}));
vi.mock("@/hooks/useModalNavigation", () => ({
  useUserModals: () => ({ openUserDetails: vi.fn(), openAddUser: mocks.openAddUser }),
}));
vi.mock("@/contexts", () => ({ useAuth: () => ({ user: { role: "giamdoc" } }) }));
vi.mock("@/components/shared/MobilePageHeader", () => ({
  MobilePageHeader: ({ actions }: { actions: ReactNode }) => <div>{actions}</div>,
}));
vi.mock("@/components/shared/MobileStatStrip", () => ({ MobileStatStrip: () => null }));
vi.mock("@/components/shared/MobileSearchInput", () => ({ MobileSearchInput: () => null }));
vi.mock("@/components/users/UserMobileList", () => ({ UserMobileList: () => null }));
vi.mock("@/components/shared/EmptyState", () => ({ EmptyState: () => null }));
vi.mock("@/components/ui/searchable-select", () => ({ SearchableSelect: () => null }));

describe("UsersPageMobile header actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("exports the user list from the named export button", () => {
    render(
      <MemoryRouter>
        <UsersPageMobile />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Xuất danh sách người dùng" }));
    expect(mocks.exportUsers).toHaveBeenCalled();
  });

  it("opens the add-user flow from the icon-only add button", () => {
    render(
      <MemoryRouter>
        <UsersPageMobile />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Thêm người dùng" }));
    expect(mocks.openAddUser).toHaveBeenCalled();
  });
});
