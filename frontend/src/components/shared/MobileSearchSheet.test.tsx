import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  MobileFilterTrigger,
  MobileSearchSheet,
} from "./MobileSearchSheet";

describe("MobileSearchSheet", () => {
  it("opens a bottom sheet from the compact trigger and autofocuses the input", async () => {
    const onSearch = vi.fn();
    render(
      <MobileSearchSheet value="" onSearch={onSearch} debounceMs={0} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Tìm kiếm..." }));

    const input = screen.getByRole("textbox", { name: "Tìm kiếm..." });
    expect(input).toHaveFocus();
  });

  it("keeps the debounced query behavior of the old inline input", async () => {
    const onSearch = vi.fn();
    render(
      <MobileSearchSheet value="" onSearch={onSearch} debounceMs={0} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Tìm kiếm..." }));
    fireEvent.change(screen.getByRole("textbox", { name: "Tìm kiếm..." }), {
      target: { value: "abc" },
    });

    await waitFor(() => expect(onSearch).toHaveBeenCalledWith("abc"));

    fireEvent.click(screen.getByRole("button", { name: "Xóa tìm kiếm" }));
    await waitFor(() => expect(onSearch).toHaveBeenCalledWith(""));
  });

  it("shows the committed query on the trigger", () => {
    render(<MobileSearchSheet value="phụ hồ" onSearch={vi.fn()} />);

    expect(screen.getByRole("button", { name: "phụ hồ" })).toBeInTheDocument();
  });
});

describe("MobileFilterTrigger", () => {
  it("reads bare 'Lọc' at zero active filters", () => {
    render(<MobileFilterTrigger activeCount={0} onClick={vi.fn()} />);

    expect(screen.getByRole("button", { name: "Lọc" })).toBeInTheDocument();
  });

  it("reads 'Lọc (N)' with the active filter count routed through formatInt", () => {
    render(<MobileFilterTrigger activeCount={1200} onClick={vi.fn()} />);

    expect(
      screen.getByRole("button", { name: "Lọc (1.200)" }),
    ).toBeInTheDocument();
  });
});
