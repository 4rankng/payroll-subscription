import * as React from "react";
import { FilterLines, SearchLg, X } from "@untitledui/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useDebouncedInput } from "@/hooks/useDebouncedInput";
import { formatInt } from "@/utils/formatters";
import { cn } from "@/lib/utils";

/**
 * PAYSUB-131: the Search/Lọc bottom-sheet pattern for dense mobile list
 * toolbars (390/320px). The inline search input is replaced by a compact
 * trigger that opens a bottom sheet holding the real input (autofocused,
 * same debounced filtering behavior as the old inline control). The filter
 * trigger reads "Lọc (N)" — N = active filter count, bare "Lọc" at zero.
 *
 * Owner ruling 29/11: no 16px inputs, no 44px minimums — controls stay on
 * the 11px/12px dense scale.
 */

const SHEET_SURFACE_CLASS =
  "max-h-[90dvh] overflow-y-auto rounded-t-2xl px-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-2";

interface MobileSearchSheetProps {
  /** Current committed query (what the toolbar filtering uses). */
  value: string;
  /** Receives committed values after the debounce, like MobileSearchInput. */
  onSearch: (value: string) => void;
  placeholder?: string;
  debounceMs?: number;
  className?: string;
}

export function MobileSearchSheet({
  value,
  onSearch,
  placeholder = "Tìm kiếm...",
  debounceMs = 300,
  className,
}: MobileSearchSheetProps) {
  const [open, setOpen] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const { localValue, handleChange, handleClear } = useDebouncedInput(
    value,
    onSearch,
    debounceMs,
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs text-muted-foreground transition-colors active:bg-muted/40",
          className,
        )}
      >
        <SearchLg className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate" title={value || placeholder}>
          {value || placeholder}
        </span>
      </button>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          className={SHEET_SURFACE_CLASS}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            inputRef.current?.focus();
          }}
        >
          <div className="mx-auto mt-2 mb-1 h-1 w-10 rounded-full bg-muted-foreground/30" />
          <SheetHeader className="pb-3">
            <SheetTitle className="text-center text-base font-semibold">
              Tìm kiếm
            </SheetTitle>
          </SheetHeader>

          <div className="relative">
            <SearchLg
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              ref={inputRef}
              value={localValue}
              onChange={handleChange}
              placeholder={placeholder}
              aria-label={placeholder}
              className="h-9 rounded-lg border-border bg-card pl-9 pr-9 text-xs"
            />
            {localValue && (
              <button
                type="button"
                onClick={handleClear}
                aria-label="Xóa tìm kiếm"
                className="absolute right-0 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground transition-colors active:bg-muted"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <Button
            type="button"
            className="mt-3 h-9 w-full rounded-lg text-xs"
            onClick={() => setOpen(false)}
          >
            Xong
          </Button>
        </SheetContent>
      </Sheet>
    </>
  );
}

interface MobileFilterTriggerProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Number of active filters; rendered as "Lọc (N)", bare "Lọc" at 0. */
  activeCount?: number;
}

export const MobileFilterTrigger = React.forwardRef<
  HTMLButtonElement,
  MobileFilterTriggerProps
>(function MobileFilterTrigger(
  { activeCount = 0, className, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors active:bg-muted/40",
        className,
      )}
      {...props}
    >
      <FilterLines className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {activeCount > 0 ? `Lọc (${formatInt(activeCount)})` : "Lọc"}
    </button>
  );
});
