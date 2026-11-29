import { SearchBar } from '@/components/shared/SearchBar';
import { FilterPill } from '@/components/shared/FilterPill';
import { generateMonthOptions } from '@/utils/dateHelpers';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ProjectFiltersProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  monthFilter?: string;
  onMonthFilterChange: (value: string | undefined) => void;
  hasFilters: boolean;
  onClearFilters: () => void;
  /** Merge point for layout overrides when the bar nests in a parent strip. */
  className?: string;
}

const monthOptions = generateMonthOptions(12).map(o => ({
  value: o.value,
  label: `T${o.value.split('-')[1]}/${o.value.split('-')[0]}`,
}));

export const ProjectFilters = ({
  searchTerm,
  onSearchChange,
  monthFilter,
  onMonthFilterChange,
  hasFilters,
  onClearFilters,
  className,
}: ProjectFiltersProps) => {
  return (
    <div className={cn('console-filter-bar', className)}>
      <SearchBar
        searchTerm={searchTerm}
        onSearchChange={onSearchChange}
        placeholder="Tìm dự án, khách hàng..."
        className="w-52"
      />

      <div className="h-5 w-px bg-border/50 shrink-0 hidden sm:block" />

      <FilterPill
        value={monthFilter ?? 'all'}
        onChange={(v) => onMonthFilterChange(v === 'all' ? undefined : v)}
        placeholder="Tháng"
        options={monthOptions}
      />

      {hasFilters && (
        <button
          onClick={onClearFilters}
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors ml-1 px-2 py-1 rounded-md hover:bg-muted/50"
        >
          <X className="h-3 w-3" />
          Xóa lọc
        </button>
      )}
    </div>
  );
};
