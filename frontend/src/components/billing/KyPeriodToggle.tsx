import { memo } from 'react';

import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { DEFAULT_KY_PERIOD, type KyPeriod } from '@/utils/ky-summary-period';
import { cn } from '@/lib/utils';

interface KyPeriodToggleProps {
  period: KyPeriod;
  periods: KyPeriod[];
  onPeriodChange: (period: KyPeriod) => void;
  className?: string;
}

/**
 * Period buttons for the Tổng quan per-Kỳ tables (PAYSUB-140): the trailing
 * 12 months (default) or one calendar year, the selected button highlighted.
 * Replaces the former dropdown on both desktop and mobile.
 */
export const KyPeriodToggle = memo(function KyPeriodToggle({
  period,
  periods,
  onPeriodChange,
  className,
}: KyPeriodToggleProps) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      value={period}
      onValueChange={(value) => {
        // Clicking the selected button deselects it ('') — keep the current period.
        if (value) onPeriodChange(value as KyPeriod);
      }}
      className={cn('shrink-0 flex-wrap', className)}
      aria-label="Chọn kỳ xem"
    >
      <ToggleGroupItem value={DEFAULT_KY_PERIOD} className="text-xs font-semibold">
        12 tháng gần nhất
      </ToggleGroupItem>
      {periods.map((option) => (
        <ToggleGroupItem key={option} value={option} className="text-xs font-semibold">
          {option}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
});
