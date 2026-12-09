import * as React from 'react';
import { SearchLg, X } from '@untitledui/icons';
import { cn } from '@/lib/utils';

interface SearchBarProps {
  searchTerm: string;
  onSearchChange: (value: string) => void;
  inputId?: string;
  placeholder?: string;
  showClearButton?: boolean;
  className?: string;
  debounceMs?: number;
}

export const SearchBar = React.memo(function SearchBar({
  searchTerm,
  onSearchChange,
  inputId,
  placeholder = 'Tìm kiếm...',
  showClearButton = true,
  className,
  debounceMs = 300,
}: SearchBarProps) {
  const [localValue, setLocalValue] = React.useState(searchTerm);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Track the last value we committed so we don't re-sync from parent echoes
  const lastCommitted = React.useRef(searchTerm);

  // Only sync inward when parent explicitly clears (e.g. "clear filters" button)
  React.useEffect(() => {
    if (searchTerm === '' && lastCommitted.current !== '') {
      lastCommitted.current = '';
      setLocalValue('');
    }
  }, [searchTerm]);

  const handleChange = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      setLocalValue(value);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        lastCommitted.current = value;
        onSearchChange(value);
      }, debounceMs);
    },
    [onSearchChange, debounceMs],
  );

  const handleClear = React.useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    lastCommitted.current = '';
    setLocalValue('');
    onSearchChange('');
  }, [onSearchChange]);

  React.useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return (
    <div
      className={cn(
        // Exact heights, never min-height: an inner input at the same height
        // as a min-height box plus the 1px borders inflates the control 2px
        // past its siblings (PAYSUB-100). One height at every device size —
        // h-8 fixed like Button; tap-target-44 restores the touch hit area.
        'inline-flex h-8 items-center gap-2 rounded-lg tap-target-44 px-3 text-sm sm:px-2.5',
        'border border-border/60 bg-card text-muted-foreground',
        'hover:border-border hover:text-foreground transition-colors duration-100',
        'focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20',
        className,
      )}
    >
      <SearchLg className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
      {/* leading-[30px] must equal the stretched height (h-8 minus the 1px
          borders): font-relative line-height makes each engine round the
          editor's vertical centering independently, sinking glyphs below
          center on hi-DPI screens (seen ~5px at DPR 2). A line box that
          fills the input removes the centering arithmetic entirely. */}
      <input
        id={inputId}
        type="text"
        autoComplete="off"
        value={localValue}
        onChange={handleChange}
        aria-label={inputId ? undefined : placeholder}
        placeholder={placeholder}
        className="min-w-0 flex-1 self-stretch leading-[30px] bg-transparent outline-none placeholder:text-muted-foreground text-foreground"
      />
      {showClearButton && localValue && (
        <button
          type="button"
          onClick={handleClear}
          className="-mr-1.5 flex w-8 shrink-0 self-stretch items-center justify-center rounded-lg tap-target-44 opacity-50 transition-all hover:bg-muted hover:opacity-100"
          aria-label="Xóa tìm kiếm"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
});
