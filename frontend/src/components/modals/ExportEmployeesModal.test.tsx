import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ExportEmployeesModal } from "./ExportEmployeesModal";

vi.mock("@/hooks/employees/useEmployeeExport", () => ({
  UNASSIGNED_EXPORT_ID: 0,
}));

const projects = [
  { id: 1, name: "Dự án A", code: "A" },
  { id: 2, name: "Dự án B", code: "B" },
];

describe("ExportEmployeesModal", () => {
  it("exports unassigned employees when 'Chưa phân công' is selected (PAYSUB-47)", () => {
    const onExport = vi.fn();
    render(
      <ExportEmployeesModal open onClose={vi.fn()} onExport={onExport} projects={projects} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Chưa phân công/ }));
    fireEvent.click(screen.getByRole("button", { name: "Xuất Excel" }));

    expect(onExport).toHaveBeenCalledWith([0]);
  });

  it("'Chọn tất cả' includes the unassigned tile", () => {
    const onExport = vi.fn();
    render(
      <ExportEmployeesModal open onClose={vi.fn()} onExport={onExport} projects={projects} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Chọn tất cả" }));
    fireEvent.click(screen.getByRole("button", { name: "Xuất Excel" }));

    expect(onExport).toHaveBeenCalledWith([0, 1, 2]);
  });

  it("project-only selection keeps unassigned employees out of the request", () => {
    const onExport = vi.fn();
    render(
      <ExportEmployeesModal open onClose={vi.fn()} onExport={onExport} projects={projects} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Dự án A/ }));
    fireEvent.click(screen.getByRole("button", { name: "Xuất Excel" }));

    expect(onExport).toHaveBeenCalledWith([1]);
  });

  it("does not export an empty selection", () => {
    const onExport = vi.fn();
    render(
      <ExportEmployeesModal open onClose={vi.fn()} onExport={onExport} projects={projects} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Xuất Excel" }));

    expect(onExport).not.toHaveBeenCalled();
  });
});
