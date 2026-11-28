import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProjectUserAccessTab } from "./ProjectUserAccessTab";
import type { Project, ProjectUser } from "@/types/api/project.types";

vi.mock("@/components/ui/user-selector", () => ({
  UserSelector: () => <div data-testid="user-selector" />,
}));

vi.mock("@/hooks/useCanEditProject", () => ({
  useProjectAccessManagement: () => ({
    projectUsers: mockedProjectUsers,
    isLoadingUsers: false,
    canManageProjectAccess: true,
  }),
}));

vi.mock("@/hooks/api/useProjects", () => ({
  useGrantProjectAccess: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRevokeProjectAccess: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

const mockedProjectUsers: ProjectUser[] = [
  {
    id: 1,
    user_id: 1,
    user_fullname: "Nguyễn Văn Cường",
    user_email: "cuongnv@vfc.com.vn",
    granted_by: 1,
    granted_at: "2026-11-28T00:00:00Z",
  },
  {
    id: 2,
    user_id: 13,
    user_fullname: "Hoàng Thị Thắm",
    user_email: "thamht@vfc.com.vn",
    granted_by: 1,
    granted_at: "2026-11-28T00:00:00Z",
  },
];

const authState = vi.hoisted(() => ({ role: "quanly" }));

vi.mock("@/lib/auth", () => ({
  authManager: {
    getUserId: () => 1,
    getUserRole: () => authState.role,
  },
}));

const project = {
  id: 82,
  name: "QA-D1-2811",
  code: "QAD12811",
  client_name: "QA Khách Hàng",
  status: "active",
  employee_count: 1,
  weekly_salary_employee_count: 0,
  monthly_salary_employee_count: 0,
  created_by: 1,
  created_at: "2026-11-28T00:00:00Z",
  updated_at: "2026-11-28T00:00:00Z",
} satisfies Project;

// The project permission tab must expose revoke for granted users — QA saw
// "no revoke button anywhere" while the list held only their own creator row
// (PAYSUB-49 follow-up evidence).
describe("ProjectUserAccessTab revoke visibility", () => {
  it("shows the revoke button on granted non-creator rows", () => {
    authState.role = "quanly";
    render(<ProjectUserAccessTab project={project} />);

    expect(
      screen.getByRole("button", { name: "Thu hồi quyền của Hoàng Thị Thắm" }),
    ).toBeInTheDocument();
  });

  it("hides revoke on the creator row for non-admins", () => {
    authState.role = "quanly";
    render(<ProjectUserAccessTab project={project} />);

    expect(
      screen.queryByRole("button", { name: "Thu hồi quyền của Nguyễn Văn Cường" }),
    ).not.toBeInTheDocument();
  });

  it("lets an admin revoke the creator too", () => {
    authState.role = "admin";
    render(<ProjectUserAccessTab project={project} />);

    expect(
      screen.getByRole("button", { name: "Thu hồi quyền của Nguyễn Văn Cường" }),
    ).toBeInTheDocument();
  });
});
