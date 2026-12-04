import { CornerDownRight } from '@untitledui/icons';
import type { FieldResult } from '@/services/api/payrate.service';
import { formatIsoDateDisplay } from '@/utils/dateHelpers';
import { cn } from '@/lib/utils';

interface PayrateFieldFeedbackProps {
  field: FieldResult | undefined;
  onApplySuggestion?: (value: string) => void;
  /** 'mobile' keeps the 44px touch target and the raw suggested value. */
  variant?: 'desktop' | 'mobile';
}

/** Inline field feedback card with optional apply-suggestion. */
export function PayrateFieldFeedback({ field, onApplySuggestion, variant = 'desktop' }: PayrateFieldFeedbackProps) {
  if (!field || field.status === 'ok' || !field.message) return null;
  const isMobile = variant === 'mobile';
  const isError = field.status === 'error';
  return (
    <div className={cn(
      'mt-1.5 rounded-xl px-3 py-2 text-xs',
      isMobile ? undefined : 'space-y-1',
      isError
        ? 'border border-utility-error-200 bg-utility-error-50 text-fg-error-primary'
        : 'border border-utility-warning-200 bg-utility-warning-50 text-fg-warning-primary',
    )}>
      <p className="font-medium">{field.message}</p>
      {field.hint && <p className={cn('opacity-80', isMobile && 'mt-0.5')}>{field.hint}</p>}
      {field.suggested_value && onApplySuggestion && (
        <button
          type="button"
          onClick={() => onApplySuggestion(field.suggested_value!)}
          className={cn(
            isMobile
              ? 'mt-1.5 flex min-h-11 items-center gap-1 text-xs font-semibold underline underline-offset-2'
              : 'flex items-center gap-1 text-xs font-semibold mt-1 underline underline-offset-2',
            isError ? 'hover:text-utility-error-700' : 'hover:text-utility-warning-700',
          )}
        >
          <CornerDownRight className="h-3 w-3" />
          Dùng giá trị: {isMobile ? field.suggested_value : formatIsoDateDisplay(field.suggested_value)}
        </button>
      )}
    </div>
  );
}

/** Input border class from field status. */
export function payrateFieldBorderClass(field: FieldResult | undefined, highlighted = false): string {
  if (!field || field.status === 'ok') {
    return highlighted ? 'border-utility-warning-400 ring-2 ring-utility-warning-200 bg-utility-warning-50/40' : '';
  }
  if (field.status === 'error') return 'border-utility-error-400 ring-1 ring-utility-error-200 bg-utility-error-50/30';
  if (field.status === 'warning') return 'border-utility-warning-400 ring-1 ring-utility-warning-200 bg-utility-warning-50/30';
  return '';
}
