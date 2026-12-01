import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import UserDetailsSheet from "./UserDetailsSheet";

const mocks = vi.hoisted(() => ({
  role: "giamdoc",
}));

vi.mock("@/contexts", () => ({
  useAuth: () => ({ user: { role: mocks.role } }),
}));

vi.mock("@/lib/auth", () => ({
  authManager: {
    getUserRole: () => mocks.role,
  },
}));

vi.mock("@/hooks/api/useUsers", () => ({
  useUserActivities: () => ({ data: undefined, isLoading: false }),
}));

vi.mock("./templates/SlideSheetTemplate", () => ({
  SlideSheetTemplate: ({
    children,
    footer,
  }: {
    children: ReactNode;
    footer?: ReactNode;
  }) => (
    <div>
      {children}
      {footer}
    </div>
  ),
}));

vi.mock("@/components/users/details/UserHeader", () => ({
  UserHeader: () => <div />,
}));

vi.mock("@/components/users/details/UserActions", () => ({
  UserActions: ({
    isEditing,
    onEdit,
    onCancel,
  }: {
    isEditing: boolean;
    onEdit: () => void;
    onCancel: () => void;
  }) =>
    isEditing ? (
      <button onClick={onCancel}>Hủy</button>
    ) : (
      <button onClick={onEdit}>Chỉnh sửa</button>
    ),
}));

vi.mock("@/components/modals/ResetPasswordModal", () => ({
  ResetPasswordModal: () => null,
}));

vi.mock("@/components/ui/confirm-dialog", () => ({
  ConfirmDialog: () => null,
}));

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
    <select
      aria-label="Vai trò"
      value={value}
      onChange={(e) => onValueChange?.(e.target.value)}
    >
      {children}
    </select>
  ),
  SelectTrigger: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectValue: () => null,
  SelectContent: ({ children }: { children?: ReactNode }) => <>{children}</>,
  SelectItem: ({
    value,
    children,
  }: {
    value: string;
    children?: ReactNode;
  }) => <option value={value}>{children}</option>,
}));

const baseUser = {
  id: 1,
  username: "chief",
  fullname: "Chief",
  email: "chief@example.com",
  role: "admin",
  is_active: true,
  created_at: "2026-11-01T08:00:00Z",
  updated_at: "2026-11-20T08:00:00Z",
};

function renderSheet(userRole: string, viewerRole: string) {
  mocks.role = viewerRole;
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <UserDetailsSheet
        user={{ ...baseUser, role: userRole } as never}
        isOpen
        onClose={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />
    </QueryClientProvider>
  );
}

function openEditor() {
  fireEvent.click(screen.getByText("Chỉnh sửa"));
}

describe("UserDetailsSheet role editing", () => {
  beforeEach(() => {
    mocks.role = "giamdoc";
  });

  it("shows an admin target's role read-only to a non-admin editor", () => {
    const { container } = renderSheet("admin", "giamdoc");
    openEditor();

    expect(screen.getByTestId("role-readonly")).toBeInTheDocument();
    expect(container.querySelector("select")).not.toBeInTheDocument();
  });

  it("offers only non-admin roles for a non-admin target to a non-admin editor", () => {
    renderSheet("quanly", "giamdoc");
    openEditor();

    expect(screen.queryByTestId("role-readonly")).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Quản trị viên" })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Kế toán" })).toBeInTheDocument();
  });

  it("keeps every role editable for an admin editor", () => {
    renderSheet("quanly", "admin");
    openEditor();

    expect(screen.queryByTestId("role-readonly")).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Quản trị viên" })).toBeInTheDocument();
  });
});
