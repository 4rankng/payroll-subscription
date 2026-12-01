import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { UserHeader } from "./UserHeader";
import type { User } from "@/types/user";

// Role badge contract: the header badge shows the account's own role. 'ketoan'
// and 'giamdoc' previously fell through a partial map to 'Người dùng'.
const userWithRole = (role: User["role"]): User => ({
  id: 1,
  email: "qa@example.com",
  username: "qa",
  fullname: "QA",
  role,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
});

describe("UserHeader role badge", () => {
  it("labels a ketoan account as Kế toán", () => {
    render(<UserHeader user={userWithRole("ketoan")} />);

    expect(screen.getByText("Kế toán")).toBeInTheDocument();
    expect(screen.queryByText("Người dùng")).not.toBeInTheDocument();
    expect(screen.queryByText("Nhân viên")).not.toBeInTheDocument();
  });

  it("labels a giamdoc account as Giám đốc", () => {
    render(<UserHeader user={userWithRole("giamdoc")} />);

    expect(screen.getByText("Giám đốc")).toBeInTheDocument();
    expect(screen.queryByText("Người dùng")).not.toBeInTheDocument();
  });
});
