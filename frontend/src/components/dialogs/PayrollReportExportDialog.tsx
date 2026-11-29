import { useState } from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useExportSaoke, useSaokeSummary } from '@/hooks/api/useSaoke';
import { TimesheetMonthSelector } from '@/components/timesheet/TimesheetMonthSelector';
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
 * Xuất sao kê: pick the kỳ lương month and download the Excel workbook. The
 * per-project statement preview is always visible — each project contributes
 * the paid timesheets inside its own configured kỳ lương window.
 */
export function PayrollReportExportDialog({ open, onOpenChange }: PayrollReportExportDialogProps) {
  const [workMonth, setWorkMonth] = useState(currentWorkMonth);
  const exportSaoke = useExportSaoke();
  const summaryQuery = useSaokeSummary(workMonth, open);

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
        <div className="px-6 pt-5 pb-4">
          <DialogTitle className="text-base font-semibold text-foreground">
            Xuất sao kê
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">
            Chọn kỳ lương và tải file sao kê Excel. Cửa sổ kỳ theo cấu hình từng dự án.
          </DialogDescription>
        </div>

        <div className="space-y-5 px-6 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Label htmlFor="saoke-export-work-month" className="text-xs font-medium text-muted-foreground">
              Kỳ lương
            </Label>
            <TimesheetMonthSelector
              value={workMonth}
              onChange={setWorkMonth}
              allowAll={false}
              className="sm:w-auto"
            />
          </div>

          <SaokePreviewPanel summary={summaryQuery.data} isLoading={summaryQuery.isPending} />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border/60 px-6 py-4">
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground"
            onClick={() => onOpenChange(false)}
          >
            Đóng
          </Button>
          <Button
            type="button"
            onClick={handleExport}
            disabled={exportSaoke.isPending || workMonth.length === 0}
          >
            {exportSaoke.isPending ? 'Đang xuất...' : 'Xuất Excel'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
