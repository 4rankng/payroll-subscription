import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createUserMobileConfig } from "./user-table-mobile";
import type { User } from "@/types/user";

// Role badge contract for the responsive users table: every role keeps its own
// label — 'ketoan' and 'giamdoc' previously fell through to 'Người dùng'.
const userWithRole = (role: User["role"]): User => ({
  id: 1,
  email: "qa@example.com",
  username: "qa",
  fullname: "QA",
  role,
  created_at: "2026-12-01T00:00:00.000Z",
  updated_at: "2026-12-01T00:00:00.000Z",
});

describe("createUserMobileConfig role field", () => {
  const roleField = createUserMobileConfig().mobileFields.find((f) => f.key === "role");

  it("labels a ketoan account as Kế toán", () => {
    expect(roleField?.render).toBeDefined();
    render(<>{roleField?.render?.(userWithRole("ketoan"))}</>);
    expect(screen.getByText("Kế toán")).toBeInTheDocument();
    expect(screen.queryByText("Người dùng")).not.toBeInTheDocument();
  });

  it("labels a giamdoc account as Giám đốc", () => {
    render(<>{roleField?.render?.(userWithRole("giamdoc"))}</>);
    expect(screen.getByText("Giám đốc")).toBeInTheDocument();
    expect(screen.queryByText("Người dùng")).not.toBeInTheDocument();
  });
});
