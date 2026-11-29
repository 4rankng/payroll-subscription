import { createContext, useContext, useEffect, useId, useState } from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { DayType, ValidationResult, PayrateStructure } from '../../types';
import { parseRateInput } from '../../utils/rateOperations';

type DiffState = 'new' | 'modified' | 'deleted' | 'unchanged';

function getDiffState(
  current: number,
  original: number | undefined,
): DiffState {
  const orig = original ?? 0;
  if (orig === current) return 'unchanged';
  if (orig === 0 && current > 0) return 'new';
  if (orig > 0 && current === 0) return 'deleted';
  return 'modified';
}

// One channel for every cell's typed-input error so the editor (which owns
// the save buttons) can block saving while any cell is invalid. Provided by
// PayrateMatrixEditor; keyed "position|dayType|hourType", null clears.
export const RateCellErrorsContext = createContext<
  ((cellKey: string, error: string | null) => void) | null
>(null);

interface RateCellProps {
  position: string;
  dayType: DayType;
  hourType: string;
  rate: number;
  readOnly?: boolean;
  validation?: ValidationResult;
  originalRates?: PayrateStructure;
  onChange: (position: string, dayType: DayType, hourType: string, value: string) => void;
}

export function RateCell({ position, dayType, hourType, rate, readOnly = false, validation, originalRates, onChange }: RateCellProps) {
  const hasError = validation?.errors.some(e => e.includes(position) && e.includes(dayType) && e.includes(hourType));
  const isEmpty = rate === 0;
  const reportCellError = useContext(RateCellErrorsContext);
  const errorId = useId();
  // Raw text while the user is editing a cell. Non-null means the last typed
  // value has not committed — either still in flight or rejected — so the
  // input must keep showing it instead of snapping back to the formatted
  // committed value (PAYSUB-51).
  const [raw, setRaw] = useState<string | null>(null);
  const parsedRaw = raw !== null ? parseRateInput(raw) : null;
  const inputError = parsedRaw && parsedRaw.kind === 'invalid' ? parsedRaw.error : null;
  const cellKey = `${position}|${dayType}|${hourType}`;

  // A cell that unmounts (position/hour type removed) must not leave its
  // error behind and block saving forever.
  useEffect(() => {
    return () => reportCellError?.(cellKey, null);
  }, [cellKey, reportCellError]);

  // Compute diff state only when originalRates is provided (edit mode)
  const diffState: DiffState | null = originalRates
    ? getDiffState(rate, (originalRates[position]?.[dayType]?.[hourType] as number) ?? 0)
    : null;

  const diffClasses: Record<DiffState, string> = {
    new:       'bg-utility-success-50 border-utility-success-400 text-fg-success-primary focus:border-utility-success-500 focus:ring-utility-success-500/20',
    modified:  'bg-utility-warning-50 border-utility-warning-400 text-fg-warning-primary focus:border-utility-warning-500 focus:ring-utility-warning-500/20',
    deleted:   'bg-utility-error-50   border-utility-error-400   text-fg-error-primary   focus:border-utility-error-500   focus:ring-utility-error-500/20',
    unchanged: '',
  };

  if (readOnly) {
    return (
      <div className={cn(
        "text-center tabular-nums text-sm px-2 py-1 rounded",
        isEmpty && !diffState ? "text-muted-foreground" : "",
        diffState && diffState !== 'unchanged' ? diffClasses[diffState] : "",
      )}>
        {isEmpty ? '—' : rate.toLocaleString('vi-VN')}
      </div>
    );
  }

  const hasDiff = diffState && diffState !== 'unchanged';

  return (
    <div className="relative group">
      <Input
        type="text"
        aria-label={`Mức lương ${position}, ${dayType}, ${hourType}`}
        aria-invalid={inputError ? true : undefined}
        aria-describedby={inputError ? errorId : undefined}
        value={raw !== null ? raw : (isEmpty ? '' : rate.toLocaleString('vi-VN'))}
        onChange={e => {
          const next = e.target.value;
          const parsed = parseRateInput(next);
          if (parsed.kind === 'valid') {
            // Keep the user's own text on screen while the cell is focused —
            // snapping to the grouped form mid-typing injects a dot (3700
            // becomes "3.700"), so the next keystroke reads "3.7000" and
            // fails the grouped-integer regex (PAYSUB-106). The value still
            // commits to the model; formatting happens on blur.
            reportCellError?.(cellKey, null);
            onChange(position, dayType, hourType, String(parsed.value));
          } else {
            // Rejected input never reaches the rates model — the previous
            // value survives every bad edit (PAYSUB-51).
            reportCellError?.(cellKey, parsed.error);
          }
          setRaw(next);
        }}
        onBlur={() => {
          // Leaving the cell snaps the display back to the grouped committed
          // value and drops any draft text.
          setRaw(null);
          reportCellError?.(cellKey, null);
        }}
        placeholder="0"
        className={cn(
          "h-11 min-w-20 rounded-md px-3 text-center text-sm font-medium tabular-nums transition-colors lg:h-10",
          (hasError || inputError) && "border-destructive",
          hasDiff
            ? diffClasses[diffState]
            : isEmpty
              ? "border-transparent bg-muted/25 text-muted-foreground placeholder:text-muted-foreground focus:bg-card"
              : "border-transparent bg-muted/35 text-foreground",
          !hasDiff && "hover:border-primary/60 focus:border-primary focus:ring-1 focus:ring-primary/20"
        )}
        onFocus={e => e.target.select()}
        onKeyDown={e => {
          if (e.key === 'Enter' || e.key === 'Tab') e.currentTarget.blur();
          if (e.key === 'Escape') {
            // Escape discards the draft and restores the committed value.
            setRaw(null);
            reportCellError?.(cellKey, null);
            e.currentTarget.blur();
          }
        }}
      />
      {inputError && (
        <p
          id={errorId}
          role="alert"
          className="absolute left-0 top-full z-10 mt-1 w-max max-w-[220px] rounded-md bg-destructive px-2 py-1 text-[11px] font-medium leading-tight text-white shadow-md"
        >
          {inputError}
        </p>
      )}
      {/* Diff indicator dot */}
      {hasDiff && (
        <span className={cn(
          "absolute top-0.5 right-0.5 h-1.5 w-1.5 rounded-full",
          diffState === 'new'      && "bg-utility-success-500",
          diffState === 'modified' && "bg-utility-warning-500",
          diffState === 'deleted'  && "bg-utility-error-500",
        )} />
      )}
    </div>
  );
}
