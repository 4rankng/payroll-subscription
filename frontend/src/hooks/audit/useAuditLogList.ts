import { useState, useMemo, useCallback } from 'react';
import { useInfiniteAuditLogs } from '@/hooks/api/useAuditLogs';
import { useInfiniteScroll } from '@/hooks/use-infinite-scroll.tsx';
import type { AuditLogsQueryParams, BackendAuditLog } from '@/types/api/audit.types';

export type AuditLogFilters = Omit<AuditLogsQueryParams, 'page' | 'pageSize'>;

/** Reset value for the audit-log filter state (pagination is hook-managed). */
export const EMPTY_FILTERS: AuditLogFilters = {};

/** Count of active filter dimensions for the badge. */
export function countActive(f: AuditLogFilters): number {
  return (
    (f.action?.length ?? 0) +
    (f.entityType?.length ?? 0) +
    (f.fromDate ? 1 : 0) +
    (f.toDate ? 1 : 0)
  );
}

/**
 * Shared AuditLogPage core (desktop + mobile shells). Owns the filter state,
 * the infinite audit-log query, flattened rows, infinite-scroll wiring and
 * the active-filter count. Shells only lay this out.
 */
export function useAuditLogList() {
  const [filters, setFilters] = useState<AuditLogFilters>(EMPTY_FILTERS);
  const [selectedLogId, setSelectedLogId] = useState<number | null>(null);

  const {
    data,
    isLoading,
    isError,
    isFetchNextPageError,
    refetch,
    isFetchingNextPage,
    fetchNextPage,
    hasNextPage,
  } = useInfiniteAuditLogs(filters);

  const logs = useMemo<BackendAuditLog[]>(
    () => data?.pages.flatMap((p) => p.data ?? []) ?? [],
    [data],
  );

  const totalRecords = data?.pages[0]?.pagination?.totalRecords ?? 0;

  const { observerRef } = useInfiniteScroll({
    hasMore: !isError && (hasNextPage ?? false),
    isLoading: isFetchingNextPage,
    onLoadMore: () => {
      fetchNextPage();
    },
    rootMargin: '300px',
    threshold: 0.1,
  });

  const handleFiltersChange = useCallback((next: AuditLogFilters) => {
    setFilters(next);
  }, []);

  const toggleAction = useCallback((a: string) => {
    setFilters((prev) => ({
      ...prev,
      action: prev.action?.includes(a)
        ? prev.action.filter((x) => x !== a)
        : [...(prev.action ?? []), a],
    }));
  }, []);

  const toggleEntity = useCallback((et: string) => {
    setFilters((prev) => ({
      ...prev,
      entityType: prev.entityType?.includes(et)
        ? prev.entityType.filter((x) => x !== et)
        : [...(prev.entityType ?? []), et],
    }));
  }, []);

  const reset = useCallback(() => setFilters(EMPTY_FILTERS), []);

  const activeCount = countActive(filters);

  return {
    filters,
    setFilters: handleFiltersChange,
    toggleAction,
    toggleEntity,
    reset,
    activeCount,
    selectedLogId,
    setSelectedLogId,
    logs,
    totalRecords,
    isLoading,
    isError,
    isFetchNextPageError,
    refetch,
    isFetchingNextPage,
    fetchNextPage,
    hasNextPage,
    observerRef,
  };
}
