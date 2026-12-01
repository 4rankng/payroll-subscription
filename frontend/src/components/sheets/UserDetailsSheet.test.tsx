import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import UserDetailsSheet from "./UserDetailsSheet";
import type { User } from "@/types/user";

// Role-label contract: the read-only 'Vai trò' row and the header badge must
// show the account's real role. 'ketoan' previously fell through a partial
// ternary/map to 'Nhân viên' (row) and 'Người dùng' (badge) while the list and
// the API said 'Kế toán'.
const mocks = vi.hoisted(() => ({
  onUpdate: vi.fn(),
  onDelete: vi.fn(),
  onClose: vi.fn(),
}));

vi.mock("@/hooks/api/useUsers", () => ({
  useUserActivities: () => ({ data: undefined, isLoading: false }),
}));
vi.mock("@/contexts", () => ({
  useAuth: () => ({ user: { role: "giamdoc" } }),
}));
vi.mock("./templates/SlideSheetTemplate", () => ({
  SlideSheetTemplate: ({
    avatar,
    children,
  }: {
    avatar?: { custom?: ReactNode };
    children?: ReactNode;
  }) => (
    <div>
      {avatar?.custom}
      {children}
    </div>
  ),
}));
vi.mock("@/components/users/details/UserActions", () => ({ UserActions: () => null }));
vi.mock("@/components/modals/ResetPasswordModal", () => ({ ResetPasswordModal: () => null }));
vi.mock("@/components/ui/confirm-dialog", () => ({ ConfirmDialog: () => null }));

const ketoanUser: User = {
  id: 2001,
  email: "qa-gd-c3-1201@example.com",
  username: "QA-GD-C3-1201",
  fullname: "Qa Gd C Test",
  role: "ketoan",
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
};

describe("UserDetailsSheet role display", () => {
  it("shows Kế toán for a ketoan account in the detail row and header badge", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <UserDetailsSheet
          user={ketoanUser}
          isOpen
          onClose={mocks.onClose}
          onUpdate={mocks.onUpdate}
          onDelete={mocks.onDelete}
        />
      </QueryClientProvider>
    );

    expect(screen.getByText("Vai trò")).toBeInTheDocument();
    expect(screen.getAllByText("Kế toán").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("Nhân viên")).not.toBeInTheDocument();
    expect(screen.queryByText("Người dùng")).not.toBeInTheDocument();
  });
});
