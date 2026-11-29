import { useState } from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useExportSaoke, useSaokeSummary } from '@/hooks/api/useSaoke';
import { SaokePreviewPanel } from '@/components/dialogs/SaokePreviewPanel';

interface PayrollReportExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const currentWorkMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Xuất sao kê: pick the kỳ lương month, preview the per-project statement
 * summary, then download the Excel workbook. Each project contributes the
 * paid timesheets inside its own configured kỳ lương window.
 */
export function PayrollReportExportDialog({ open, onOpenChange }: PayrollReportExportDialogProps) {
  const [workMonth, setWorkMonth] = useState(currentWorkMonth);
  const [showPreview, setShowPreview] = useState(false);
  const exportSaoke = useExportSaoke();
  const summaryQuery = useSaokeSummary(workMonth, showPreview && open);

  const handleExport = async () => {
    try {
      await exportSaoke.mutateAsync(workMonth);
      onOpenChange(false);
    } catch {
      // Error notification is owned by the hook; keep the dialog open to retry.
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden rounded-xl p-0 sm:max-w-lg">
        <div className="flex flex-col items-start gap-1 border-b bg-card px-5 py-4">
          <DialogTitle className="text-base font-semibold text-foreground">
            Xuất sao kê
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Chọn kỳ lương và tải file sao kê Excel. Cửa sổ kỳ theo cấu hình từng dự án.
          </DialogDescription>
        </div>

        <div>
          <div className="flex items-center gap-3 px-5 py-4">
            <Label
              htmlFor="saoke-export-work-month"
              className="text-xs font-medium text-muted-foreground"
            >
              Kỳ lương
            </Label>
            <Input
              id="saoke-export-work-month"
              type="month"
              value={workMonth}
              onChange={(event) => {
                setWorkMonth(event.target.value);
                setShowPreview(false);
              }}
              className="h-9 w-40 tabular-nums"
            />
          </div>

          {showPreview && (
            <div className="px-5 pb-4">
              <SaokePreviewPanel
                summary={summaryQuery.data}
                isLoading={summaryQuery.isPending}
              />
            </div>
          )}
        </div>

        <DialogFooter className="justify-between border-t bg-muted/30 px-5 py-3">
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground"
            onClick={() => onOpenChange(false)}
          >
            Đóng
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={() => setShowPreview(true)}>
              Xem trước
            </Button>
            <Button
              type="button"
              onClick={handleExport}
              disabled={exportSaoke.isPending || workMonth.length === 0}
            >
              {exportSaoke.isPending ? 'Đang xuất...' : 'Xuất Excel'}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
