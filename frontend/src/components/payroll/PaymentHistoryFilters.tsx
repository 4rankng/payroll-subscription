import { memo } from 'react';
import { SearchBar } from '@/components/shared/SearchBar';
import { TimesheetMonthSelector } from '@/components/timesheet/TimesheetMonthSelector';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getCurrentMonthValue } from '@/utils/bankTransferHistoryHelpers';
import type { PaymentHistoryFilters as FiltersType } from '@/types/api/payroll.types';

/** PRD §5.7 cycle windows — labels mirror the Kỳ payment windows. */
const KY_OPTIONS = [
  { value: 0, label: 'Tất cả kỳ' },
  { value: 1, label: 'Kỳ 1 · 1–7' },
  { value: 2, label: 'Kỳ 2 · 8–14' },
  { value: 3, label: 'Kỳ 3 · 15–21' },
  { value: 4, label: 'Kỳ 4 · 22–cuối tháng' },
] as const;

interface PaymentHistoryFiltersProps {
  filters: FiltersType;
  onFiltersChange: (filters: FiltersType) => void;
  onClearFilters: () => void;
  hasFilters: boolean;
  totalResults?: number;
}

/**
 * PRD §5.7 filter set: work month (YYYY-MM, default current), Kỳ 1-4 and a
 * free-text search over name / CCCD / transfer note / bank transaction code.
 */
export const PaymentHistoryFilters = memo(function PaymentHistoryFilters({
  filters,
  onFiltersChange,
  onClearFilters,
  hasFilters,
}: PaymentHistoryFiltersProps) {
  const set = (patch: Partial<FiltersType>) =>
    onFiltersChange({ ...filters, ...patch, page: 1 });

  return (
    <div className="console-filter-bar flex-wrap">
      <label className="flex min-h-[36px] w-[calc(50%-3px)] shrink-0 items-center gap-1.5 text-[12px] font-medium text-muted-foreground max-[359px]:w-full sm:w-auto">
        Tháng
        {/* PAYSUB-129: native <input type=month> rendered browser-locale
            labels ("November 2026") — swap for the Vietnamese TimesheetMonthSelector
            (T11/2026 + MonthPicker), same pattern as the sào kê dialogs
            (PAYSUB-122). Future months stay excluded like the old max attr. */}
        <TimesheetMonthSelector
          value={filters.month ?? getCurrentMonthValue()}
          onChange={(month) => set({ month: month > getCurrentMonthValue() ? getCurrentMonthValue() : month })}
          allowAll={false}
          className="min-w-0 flex-1 sm:flex-none"
        />
      </label>

      <label className="flex min-h-[36px] w-[calc(50%-3px)] shrink-0 items-center gap-1.5 text-[12px] font-medium text-muted-foreground max-[359px]:w-full sm:w-auto">
        Kỳ
        {/* Radix Select: the popover renders in-app (white surface, ring,
            shadow, hover states) instead of the OS-drawn native <select>
            menu, which CSS cannot style. */}
        <Select
          value={String(filters.ky ?? 0)}
          onValueChange={(value) => {
            const ky = Number(value);
            set({ ky: ky > 0 ? ky : undefined });
          }}
        >
          <SelectTrigger
            aria-label="Lọc theo kỳ thanh toán"
            className="min-w-0 flex-1 sm:w-40"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {KY_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={String(option.value)}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>

      <div className="flex w-full items-center gap-2 sm:contents">
        <SearchBar
          searchTerm={filters.search ?? ''}
          onSearchChange={(value) => set({ search: value || undefined })}
          placeholder="Tìm tên, CCCD, mã CK, mã GD…"
          className="min-w-0 flex-1 sm:min-w-[220px]"
        />

        {hasFilters && (
          <button
            type="button"
            onClick={onClearFilters}
            className="shrink-0 text-[12px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            Xóa lọc
          </button>
        )}
      </div>
    </div>
  );
});
