import { useState } from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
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

const currentReportDate = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

/**
 * Xuất sao kê: pick the report date (Ngày báo cáo) and download the Excel
 * workbook. The per-project statement preview is always visible — the
 * statement covers the platform Kỳ window the report date resolves to.
 */
export function PayrollReportExportDialog({ open, onOpenChange }: PayrollReportExportDialogProps) {
  const [reportDate, setReportDate] = useState(currentReportDate);
  const exportSaoke = useExportSaoke();
  const summaryQuery = useSaokeSummary(reportDate, open);

  const handleExport = async () => {
    try {
      await exportSaoke.mutateAsync(reportDate);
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
            Chọn ngày báo cáo và tải file sao kê Excel.
          </DialogDescription>
        </div>

        <div className="space-y-5 px-6 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Label htmlFor="saoke-export-report-date" className="text-xs font-medium text-muted-foreground">
              Ngày báo cáo
            </Label>
            <Input
              id="saoke-export-report-date"
              type="date"
              value={reportDate}
              onChange={(event) => setReportDate(event.target.value)}
              className="h-9 w-44 tabular-nums sm:w-auto"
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
            disabled={exportSaoke.isPending || reportDate.length === 0}
          >
            {exportSaoke.isPending ? 'Đang xuất...' : 'Xuất Excel'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
