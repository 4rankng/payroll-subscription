import { memo } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { formatFullCurrency } from '@/utils/formatters';
import { Info } from 'lucide-react';

interface RatePreviewCardProps {
  ratePreview?: number;
  hoursWorked: number;
}

export const RatePreviewCard = memo(({ ratePreview, hoursWorked }: RatePreviewCardProps) => {
  if (!ratePreview) return null;

  return (
    <Alert>
      <Info className="h-4 w-4" />
      <AlertDescription>
        Mức lương dự kiến: <strong>{formatFullCurrency(ratePreview)}/giờ</strong>
        {hoursWorked > 0 && (
          <span> → Tổng: <strong>{formatFullCurrency(ratePreview * hoursWorked)}</strong></span>
        )}
      </AlertDescription>
    </Alert>
  );
});

RatePreviewCard.displayName = 'RatePreviewCard';
