import * as React from 'react';
import { SearchLg, X } from '@untitledui/icons';
import { Input } from '@/components/ui/input';
import { useDebouncedInput } from '@/hooks/useDebouncedInput';
import { cn } from '@/lib/utils';

interface MobileSearchInputProps {
  value: string;
  onSearch: (value: string) => void;
  placeholder?: string;
  className?: string;
  debounceMs?: number;
}

/**
 * Full-height (h-11) search input for mobile pages.
 * Owns local state + debounce so the parent only receives committed values.
 */
export const MobileSearchInput = React.memo(function MobileSearchInput({
  value,
  onSearch,
  placeholder = 'Tìm kiếm...',
  className,
  debounceMs = 300,
}: MobileSearchInputProps) {
  const { localValue, handleChange, handleClear } = useDebouncedInput(value, onSearch, debounceMs);

  return (
    <div className={cn('relative flex-1', className)}>
      <SearchLg className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" aria-hidden="true" />
      <Input
        placeholder={placeholder}
        value={localValue}
        onChange={handleChange}
        autoComplete="off"
        aria-label={placeholder}
        // leading matches the content height (h-11 − border − py-1) so the
        // placeholder sits dead center on hi-DPI screens. `!` must match the
        // Input default variant's !leading-[22px] — important-vs-important
        // resolves by stylesheet order, where [34px] sorts after [22px].
        className="h-11 !leading-[34px] rounded-lg border-border bg-card pl-9 pr-11 sm:pl-9 sm:pr-11"
      />
      {localValue && (
        <button
          type="button"
          onClick={handleClear}
          className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label="Xóa tìm kiếm"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
});
