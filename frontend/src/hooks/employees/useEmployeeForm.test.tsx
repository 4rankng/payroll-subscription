import { renderHook, act } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useEmployeeForm } from "./useEmployeeForm";
import type { Employee } from "@/types/api/employee.types";

const mocks = vi.hoisted(() => ({
  toast: vi.fn(),
  mutateAsync: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/components/ui/sonner", () => ({ toast: mocks.toast }));
vi.mock("@/hooks/api/useProjectEmployees", () => ({
  useUpdateEmployeeProjectAssignment: () => ({ mutateAsync: mocks.mutateAsync }),
}));

// Legacy records can carry a fullname with digits; editing any other field
// must still save, while an edited invalid fullname must still block.
const legacyDigitNameEmployee: Employee = {
  id: 1886,
  fullname: "QA Payqa4 GD1",
  cccd: "",
  current_projects: [],
};

describe("useEmployeeForm save validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("saves other fields without validating an untouched legacy fullname containing digits", async () => {
    const onUpdate = vi.fn();
    const { result } = renderHook(() =>
      useEmployeeForm({ employee: legacyDigitNameEmployee, onUpdate })
    );

    act(() => {
      result.current.handleInputChange("address", "12 Đường Lê Lợi");
    });
    await act(async () => {
      await result.current.handleSave();
    });

    expect(onUpdate).toHaveBeenCalledWith(
      1886,
      expect.objectContaining({ address: "12 Đường Lê Lợi" })
    );
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it("blocks the save when the edited fullname is invalid", async () => {
    const onUpdate = vi.fn();
    const { result } = renderHook(() =>
      useEmployeeForm({ employee: legacyDigitNameEmployee, onUpdate })
    );

    act(() => {
      result.current.handleInputChange("fullname", "QA Payqa4 GD2");
    });
    await act(async () => {
      await result.current.handleSave();
    });

    expect(onUpdate).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Lỗi xác thực" })
    );
  });
});
