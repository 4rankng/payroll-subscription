import { useState } from 'react';
import { Download } from 'lucide-react';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { PaymentHistoryTable } from '@/components/payroll/PaymentHistoryTable';
import { PaymentHistoryFilters } from '@/components/payroll/PaymentHistoryFilters';
import { usePaymentHistoryPage } from '@/hooks/partner/usePaymentHistoryPage';
import { formatFullCurrency, formatInt } from '@/utils/formatters';
import type { SortingState } from '@tanstack/react-table';

function SummaryStrip({ summary, isLoading }: { summary?: { total_amount_vnd: number; bank_entry_count: number; employee_count: number }; isLoading: boolean }) {
  if (isLoading) {
    return (
      <div className="grid grid-cols-3 gap-2" aria-busy="true" aria-label="Đang tải tổng hợp">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="console-panel h-[52px] animate-pulse rounded-xl bg-muted/60" />
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-2">
      <div className="console-panel px-3 py-2">
        <p className="console-label">Tổng đã chuyển</p>
        <p className="console-value mt-1 text-lg font-semibold">{formatFullCurrency(summary?.total_amount_vnd ?? 0)}</p>
      </div>
      <div className="console-panel px-3 py-2">
        <p className="console-label">Bút toán ngân hàng</p>
        <p className="console-value mt-1 text-lg font-semibold">{formatInt(summary?.bank_entry_count ?? 0)}</p>
      </div>
      <div className="console-panel px-3 py-2">
        <p className="console-label">Nhân viên</p>
        <p className="console-value mt-1 text-lg font-semibold">{formatInt(summary?.employee_count ?? 0)}</p>
      </div>
    </div>
  );
}

export default function PaymentHistoryPage() {
  const {
    filters, data, isLoading, isError, refetch, exportMutation, slowLoading,
    queryError, hasFilters, handleFiltersChange, handleClearFilters, handleExport,
    handlePageChange, handlePageSizeChange, handlePickMonth, handleUploadStatement,
  } = usePaymentHistoryPage();
  const [sorting, setSorting] = useState<SortingState>([{ id: 'processed_at', desc: true }]);

  return (
    <div className="ph-ledger-page space-y-3 p-3 sm:p-4 max-[1023px]:pb-[calc(4.25rem_+_env(safe-area-inset-bottom))]">
      <PageHeader
        title="Lịch sử trả lương"
        meta="Bút toán chuyển khoản đã đối chiếu"
        metaVariant="sans"
      >
        <Button variant="outline" size="sm" onClick={handleExport} disabled={exportMutation.isPending}>
          <Download className="mr-1.5 size-3.5" />
          Xuất Excel
        </Button>
      </PageHeader>

      {!isError && <SummaryStrip summary={data?.summary} isLoading={isLoading} />}

      <PaymentHistoryFilters
        filters={filters}
        onFiltersChange={handleFiltersChange}
        onClearFilters={handleClearFilters}
        hasFilters={hasFilters}
      />

      <PaymentHistoryTable
        data={data?.rows ?? []}
        isLoading={isLoading}
        slowLoading={slowLoading}
        error={queryError}
        onRetry={() => void refetch()}
        onPickDateRange={handlePickMonth}
        onUploadStatement={handleUploadStatement}
        pagination={{
          page: data?.page ?? 1,
          pageSize: data?.page_size ?? 50,
          totalPages: Math.ceil((data?.total ?? 0) / (data?.page_size ?? 50)),
          totalRecords: data?.total ?? 0,
        }}
        sorting={sorting}
        onSortingChange={setSorting}
        onPageChange={handlePageChange}
        onPageSizeChange={handlePageSizeChange}
      />
    </div>
  );
}
