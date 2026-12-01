import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import ProjectsPage from "./index";

const mocks = vi.hoisted(() => ({
  claimMutate: vi.fn(),
  releaseMutate: vi.fn(),
  openPartnerProjectDetails: vi.fn(),
  openCreateProject: vi.fn(),
  useProjectsMock: vi.fn(),
}));

const claimedProject = {
  id: 11,
  name: "Dự án đã thêm",
  code: "PA11",
  client_name: "KH A",
  employee_count: 3,
  is_claimed: true,
  can_open: true,
};
const unclaimedProject = {
  id: 22,
  name: "Dự án chưa thêm",
  code: "PA22",
  client_name: "KH B",
  employee_count: 4,
  is_claimed: false,
  can_open: false,
};

vi.mock("@/hooks/api/useProjects", () => ({
  useProjects: mocks.useProjectsMock,
}));
vi.mock("@/hooks/api/useEmployees", () => ({
  useClaimProjectEmployees: () => ({
    mutate: mocks.claimMutate,
    isPending: false,
    variables: undefined,
  }),
  useReleaseProjectEmployees: () => ({
    mutate: mocks.releaseMutate,
    isPending: false,
  }),
}));
vi.mock("@/hooks/partner/usePartnerProjectSummary", () => ({
  usePartnerProjectSummary: () => ({
    data: { total_projects: 2, total_employees: 7 },
  }),
}));
vi.mock("@/hooks/useModalNavigation", () => ({
  useProjectModals: () => ({
    openCreateProject: mocks.openCreateProject,
    openPartnerProjectDetails: mocks.openPartnerProjectDetails,
  }),
}));
vi.mock("@/components/ui/confirm-dialog", () => ({
  ConfirmDialog: ({ open, title, confirmText, onConfirm }: {
    open: boolean;
    title: string;
    confirmText?: string;
    onConfirm?: () => void | Promise<void>;
  }) =>
    open ? (
      <div>
        <p>{title}</p>
        <button onClick={onConfirm}>{confirmText}</button>
      </div>
    ) : null,
}));

function renderPage() {
  return render(
    <MemoryRouter>
      <ProjectsPage />
    </MemoryRouter>,
  );
}

describe("PartnerProjectsPage quanly scope tabs (PAYSUB-155)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("userRole", "quanly");
    // Low total keeps the default view in cards mode; either mode exercises
    // the same handlers, cards render ClaimToggleButton per row.
    mocks.useProjectsMock.mockReturnValue({
      data: { data: [claimedProject, unclaimedProject], pagination: { page: 1, pageSize: 50, totalPages: 1, totalRecords: 2 } },
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: vi.fn(),
    });
  });

  afterEach(() => {
    localStorage.removeItem("userRole");
  });

  it("quanly thấy hai tab, mặc định 'Dự án của tôi' → scope=mine; đổi tab → scope=global", () => {
    renderPage();

    expect(screen.getByRole("tab", { name: "Dự án của tôi" })).toHaveAttribute("aria-selected", "true");
    expect(mocks.useProjectsMock).toHaveBeenLastCalledWith(expect.objectContaining({ scope: "mine" }));

    fireEvent.click(screen.getByRole("tab", { name: "Tất cả" }));
    expect(mocks.useProjectsMock).toHaveBeenLastCalledWith(expect.objectContaining({ scope: "global" }));
  });

  it("'Thêm' gọi claim không duyệt; 'Gỡ' mở xác nhận rồi release", () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Thêm dự án Dự án chưa thêm vào danh sách của tôi" }));
    expect(mocks.claimMutate).toHaveBeenCalledWith(22);

    fireEvent.click(screen.getByRole("button", { name: "Gỡ dự án Dự án đã thêm khỏi danh sách của tôi" }));
    expect(mocks.releaseMutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("Gỡ dự án"));
    expect(mocks.releaseMutate).toHaveBeenCalledWith(11, expect.objectContaining({ onSettled: expect.any(Function) }));
  });

  it("hàng can_open=false không mở chi tiết, không có 'Bảng công'", () => {
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Xem chi tiết dự án Dự án chưa thêm" }));
    expect(mocks.openPartnerProjectDetails).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Mở bảng công dự án Dự án chưa thêm" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Xem chi tiết dự án Dự án đã thêm" }));
    expect(mocks.openPartnerProjectDetails).toHaveBeenCalledWith("11");
  });

  it("ketoan không thấy tab, không thao tác thêm/gỡ, list không scope", () => {
    localStorage.setItem("userRole", "ketoan");
    renderPage();

    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("button", { name: /vào danh sách của tôi/ })).toBeNull();
    expect(mocks.useProjectsMock).toHaveBeenLastCalledWith(expect.not.objectContaining({ scope: expect.anything() }));
  });
});
