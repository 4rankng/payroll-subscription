import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCreateUser, useDeleteUser, useUpdateUser } from "./useUsers";
import { QueryKeys } from "@/lib/queryKeys";

// Cache contract: the Users pages read the infinite-list family (search
// variants included), so every users mutation must invalidate that family
// after commit — a delete that only invalidates ['users','list'] leaves the
// deleted row cached under its search-term key.
vi.mock("@/services/api/user.service", () => ({
  userService: {
    deleteUser: vi.fn().mockResolvedValue(undefined),
    updateUser: vi.fn().mockResolvedValue({ data: { id: 2001 } }),
    createUser: vi.fn().mockResolvedValue({ data: { id: 2002 } }),
  },
}));
vi.mock("@/utils/error-handler", () => ({
  showSuccessNotification: vi.fn(),
  showErrorNotification: vi.fn(),
}));

const setup = () => {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, wrapper };
};

const seededSearchKey = QueryKeys.users.infiniteList({ search: "QA-GD-C3-1201" });

describe("users mutations invalidate the infinite-list family", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("delete invalidates cached search variants", async () => {
    const { queryClient, wrapper } = setup();
    queryClient.setQueryData(seededSearchKey, { pages: [], pageParams: [] });

    const { result } = renderHook(() => useDeleteUser(), { wrapper });
    await result.current.mutateAsync(2001);

    await waitFor(() => {
      expect(queryClient.getQueryState(seededSearchKey)?.isInvalidated).toBe(true);
    });
  });

  it("create invalidates cached search variants", async () => {
    const { queryClient, wrapper } = setup();
    queryClient.setQueryData(seededSearchKey, { pages: [], pageParams: [] });

    const { result } = renderHook(() => useCreateUser(), { wrapper });
    await result.current.mutateAsync({ username: "qa", password: "x", fullname: "QA", role: "nhanvien" });

    await waitFor(() => {
      expect(queryClient.getQueryState(seededSearchKey)?.isInvalidated).toBe(true);
    });
  });

  it("update invalidates cached search variants", async () => {
    const { queryClient, wrapper } = setup();
    queryClient.setQueryData(seededSearchKey, { pages: [], pageParams: [] });

    const { result } = renderHook(() => useUpdateUser(), { wrapper });
    await result.current.mutateAsync({ id: 2001, data: { fullname: "QA New" } });

    await waitFor(() => {
      expect(queryClient.getQueryState(seededSearchKey)?.isInvalidated).toBe(true);
    });
  });
});
