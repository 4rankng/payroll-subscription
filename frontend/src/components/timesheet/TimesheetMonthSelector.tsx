import { useState, useCallback } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MonthPicker } from '@/components/ui/month-picker';
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { format, addMonths, subMonths, startOfMonth, parse } from 'date-fns';
import { cn } from '@/lib/utils';

interface TimesheetMonthSelectorProps {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  /**
   * Month-scoped consumers (Sổ cái) whose queries cannot span months pass
   * false to hide the "Tất cả" option entirely — selecting it there produced
   * a "Tháng all · 0 file" dead state.
   */
  allowAll?: boolean;
  /**
   * 'stepper' (default) renders prev/next chevrons around the month label;
   * 'pill' is the compact "T11/2026" trigger for the mobile top bar.
   */
  variant?: 'stepper' | 'pill';
}

export const TimesheetMonthSelector: React.FC<TimesheetMonthSelectorProps> = ({
  value,
  onChange,
  className,
  allowAll = true,
  variant = 'stepper',
}) => {
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);

  const selectedDate = value !== 'all'
    ? startOfMonth(parse(value + '-01', 'yyyy-MM-dd', new Date()))
    : startOfMonth(new Date());

  const handlePreviousMonth = useCallback(() => {
    const current = value !== 'all' ? selectedDate : new Date();
    onChange(format(subMonths(current, 1), 'yyyy-MM'));
  }, [value, selectedDate, onChange]);

  const handleNextMonth = useCallback(() => {
    const current = value !== 'all' ? selectedDate : new Date();
    onChange(format(addMonths(current, 1), 'yyyy-MM'));
  }, [value, selectedDate, onChange]);

  const handleMonthSelect = useCallback((month: string) => {
    onChange(month);
    setIsCalendarOpen(false);
  }, [onChange]);

  const handleShowAll = useCallback(() => {
    onChange('all');
  }, [onChange]);

  // "T5/2026" compact label; "Chọn tháng" when Tất cả
  const monthShort = `T${format(selectedDate, 'M/yyyy')}`;
  const isPill = variant === 'pill';

  return (
    <div
      className={cn(
        isPill
          ? 'inline-flex'
          // No overflow-hidden: it would clip the children's tap-target-44 hit
          // areas (see tap-target-44 in utilities.css). Each edge control
          // carries its own rounding instead.
          : 'grid w-full grid-cols-[auto_minmax(0,1fr)_auto] rounded-xl border border-border/80 bg-card shadow-sm sm:w-auto',
        className,
      )}
    >
      {!isPill && (
        <button
          type="button"
          onClick={handlePreviousMonth}
          aria-label="Tháng trước"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-l-xl tap-target-44 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
      )}

      <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className={
              isPill
                ? 'flex h-8 shrink-0 items-center gap-1 rounded-full border border-border/80 bg-card px-2.5 text-foreground transition-colors hover:bg-muted'
                : '-ml-px flex h-8 min-w-0 items-center justify-center bg-muted/35 px-2.5 tap-target-44 transition-colors hover:bg-muted'
            }
            aria-label="Chọn tháng"
          >
            {value === 'all' ? (
              <span className="whitespace-nowrap text-xs font-semibold">Chọn tháng</span>
            ) : (
              <span className="whitespace-nowrap text-xs font-semibold tabular-nums text-foreground">
                {monthShort}
              </span>
            )}
            {isPill && <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="end">
          <MonthPicker value={value} onChange={handleMonthSelect} />
          {allowAll && (
            <div className="border-t border-border p-1">
              {/* PAYSUB-94: scope toggle lives inside the picker, not beside
                  the stepper — one control per surface, no mis-taps. */}
              <button
                type="button"
                onClick={() => { handleShowAll(); setIsCalendarOpen(false); }}
                className={cn(
                  'flex w-full items-center justify-center rounded-md px-3 py-2 tap-target-44 text-xs font-semibold transition-colors',
                  value === 'all'
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                Tất cả
              </button>
            </div>
          )}
        </PopoverContent>
      </Popover>

      {!isPill && (
        <button
          type="button"
          onClick={handleNextMonth}
          aria-label="Tháng sau"
          className="-ml-px flex h-8 w-8 shrink-0 items-center justify-center rounded-r-xl tap-target-44 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};
