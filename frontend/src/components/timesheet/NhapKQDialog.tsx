import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { TransferUploadPanel } from '@/components/billing/TransferUploadPanel';
import { TimesheetMonthSelector } from '@/components/timesheet/TimesheetMonthSelector';
import { QueryKeys } from '@/lib/queryKeys';

interface NhapKQDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const currentWorkMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Nhập KQ chuyển lô (timesheet page): upload a bank transfer-result workbook
 * (MBank "Kết quả giao dịch" statement, OnePay eMB_BulkPayment or the CCCD
 * convention) for one Kỳ of the picked month. The panel reports per-row
 * matches/failures inline; matched rows leave the pending cohort.
 */
export function NhapKQDialog({ open, onOpenChange }: NhapKQDialogProps) {
  const [workMonth, setWorkMonth] = useState(currentWorkMonth);
  const queryClient = useQueryClient();

  const handleUploaded = () => {
    void queryClient.invalidateQueries({ queryKey: QueryKeys.billing.all });
    void queryClient.invalidateQueries({ queryKey: QueryKeys.timesheets.all });
    void queryClient.invalidateQueries({ queryKey: QueryKeys.timesheets.legacyAll });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] max-w-lg gap-0 overflow-y-auto rounded-xl p-0 sm:max-w-2xl">
        <div className="px-6 pt-5 pb-4">
          <DialogTitle className="text-base font-semibold text-foreground">
            Nhập KQ chuyển lô
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">
            Tải lên file kết quả chuyển khoản từ ngân hàng (MBank – Kết quả giao dịch, eMB_BulkPayment hoặc danh sách CCCD). Dòng khớp sẽ được đánh dấu đã trả.
          </DialogDescription>
        </div>

        <div className="space-y-4 px-6 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Label htmlFor="nhap-kq-month" className="text-xs font-medium text-muted-foreground">
              Tháng
            </Label>
            <TimesheetMonthSelector
              value={workMonth}
              onChange={setWorkMonth}
              allowAll={false}
              className="sm:w-auto"
            />
          </div>

          <TransferUploadPanel workMonth={workMonth} onUploaded={handleUploaded} />
        </div>
      </DialogContent>
    </Dialog>
  );
}
