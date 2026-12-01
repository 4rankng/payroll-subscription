import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import AddUserSheet from "./AddUserSheet";

const mocks = vi.hoisted(() => ({
  role: "giamdoc",
}));

vi.mock("@/contexts", () => ({
  useAuth: () => ({ user: { role: mocks.role } }),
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

vi.mock("@/components/ui/user-avatar", () => ({
  UserAvatar: () => <div />,
}));

describe("AddUserSheet role options", () => {
  beforeEach(() => {
    mocks.role = "giamdoc";
  });

  it("offers no admin role to a non-admin creator", () => {
    render(
      <AddUserSheet isOpen onClose={vi.fn()} onAddUser={vi.fn()} />
    );

    expect(screen.queryByRole("option", { name: "Quản trị viên" })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Quản lý" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Kế toán" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Nhân viên" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Giám đốc" })).toBeInTheDocument();
  });

  it("still offers the admin role to an admin creator", () => {
    mocks.role = "admin";
    render(
      <AddUserSheet isOpen onClose={vi.fn()} onAddUser={vi.fn()} />
    );

    expect(screen.getByRole("option", { name: "Quản trị viên" })).toBeInTheDocument();
  });
});
