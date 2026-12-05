import { useState, useCallback, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useBankTransferHistories, useExportBankTransferHistories } from '@/hooks/api/usePaymentHistory';
import { getCurrentMonthValue } from '@/utils/bankTransferHistoryHelpers';
import type { PaymentHistoryFilters as FiltersType } from '@/types/api/payroll.types';

/** The statement-upload entry (Tải lên kết quả chuyển khoản) lives here. */
const STATEMENT_UPLOAD_PATH = '/timesheet';

/**
 * Shared payment-history page core (desktop + mobile shells). Owns the filters
 * state, the bank-transfer history query, the export wiring, the slow-load
 * indicator and all filter/pagination callbacks. Shells only lay this out.
 */
export function usePaymentHistoryPage() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FiltersType>(() => ({
    month: getCurrentMonthValue(),
    page: 1,
    pageSize: 50,
  }));

  const { data, isLoading, isError, error, refetch } = useBankTransferHistories(filters);
  const exportMutation = useExportBankTransferHistories();

  // The UI shows a fixed Vietnamese message — the raw failure is
  // logged here only, for diagnosis.
  useEffect(() => {
    if (error) console.error('[payment-history] ledger load failed', error);
  }, [error]);

  // 3s slow-load status: flips the "Đang tải lịch sử đối chiếu…" label on.
  const [slowLoading, setSlowLoading] = useState(false);
  useEffect(() => {
    if (!isLoading) {
      setSlowLoading(false);
      return;
    }
    const timer = setTimeout(() => setSlowLoading(true), 3000);
    return () => clearTimeout(timer);
  }, [isLoading]);

  const handleFiltersChange = useCallback((newFilters: FiltersType) => {
    setFilters((prev) => ({ ...prev, ...newFilters, page: 1 }));
  }, []);

  const handleClearFilters = useCallback(() => {
    setFilters({ month: getCurrentMonthValue(), page: 1, pageSize: 50 });
  }, []);

  const handleExport = useCallback(() => {
    exportMutation.mutate(filters);
  }, [exportMutation, filters]);

  const handlePageChange = useCallback((page: number) => {
    setFilters((prev) => ({ ...prev, page }));
  }, []);

  const handlePageSizeChange = useCallback((pageSize: number) => {
    setFilters((prev) => ({ ...prev, pageSize, page: 1 }));
  }, []);

  const handlePickMonth = useCallback(() => {
    setFilters({ month: getCurrentMonthValue(), page: 1, pageSize: 50 });
  }, []);

  const handleUploadStatement = useCallback(() => {
    navigate(STATEMENT_UPLOAD_PATH);
  }, [navigate]);

  const hasFilters = useMemo(() => {
    return !!(filters.search || filters.ky || filters.month !== getCurrentMonthValue());
  }, [filters]);

  const queryError = isError
    ? error instanceof Error
      ? error
      : new Error('Không thể truy vấn dữ liệu từ máy chủ.')
    : null;

  return {
    filters,
    data,
    isLoading,
    isError,
    refetch,
    exportMutation,
    slowLoading,
    queryError,
    hasFilters,
    handleFiltersChange,
    handleClearFilters,
    handleExport,
    handlePageChange,
    handlePageSizeChange,
    handlePickMonth,
    handleUploadStatement,
  };
}
