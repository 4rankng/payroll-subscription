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
import {
  useSaokeRecipients,
  useSaokeSummary,
  useSendSaokeEmail,
} from '@/hooks/api/useSaoke';
import { SaokePreviewPanel } from '@/components/dialogs/SaokePreviewPanel';
import { SaokeRecipientsDialog } from '@/components/dialogs/SaokeRecipientsDialog';

interface PayrollReportEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const currentReportDate = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

/** Read-only chip row of the persisted recipient list. */
function RecipientChips({ emails, empty }: { emails: string[]; empty: string }) {
  if (emails.length === 0) {
    return <p className="text-xs text-muted-foreground">{empty}</p>;
  }
  return (
    <div className="flex flex-wrap gap-1.5">
      {emails.map((email) => (
        <span
          key={email}
          className="inline-flex h-7 max-w-full items-center rounded-md border border-border/60 bg-muted px-2 text-[13px] text-foreground"
        >
          <span className="truncate">{email}</span>
        </span>
      ))}
    </div>
  );
}

/**
 * Gửi sao kê qua email: pick the report date (Ngày báo cáo), review the
 * always-visible statement preview, then send to the persisted recipient
 * list. The list is configured once via "Thiết lập" (SaokeRecipientsDialog)
 * and saved in the backend DB — this dialog renders the saved values and
 * never mutates them.
 */
export function PayrollReportEmailDialog({ open, onOpenChange }: PayrollReportEmailDialogProps) {
  const [reportDate, setReportDate] = useState(currentReportDate);
  const [configOpen, setConfigOpen] = useState(false);

  const recipientsQuery = useSaokeRecipients();
  const sendEmail = useSendSaokeEmail();
  const summaryQuery = useSaokeSummary(reportDate, open);

  const to = recipientsQuery.data?.to ?? [];
  const cc = recipientsQuery.data?.cc ?? [];
  const canSend = to.length > 0 && reportDate.length > 0 && !sendEmail.isPending;

  const handleSend = async () => {
    try {
      await sendEmail.mutateAsync({
        report_date: reportDate,
        to,
        cc,
      });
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
            Gửi sao kê qua email
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">
            Chọn ngày báo cáo, xem số tiền theo từng dự án rồi gửi cho người nhận đã lưu.
          </DialogDescription>
        </div>

        <div className="space-y-5 px-6 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Label htmlFor="saoke-email-report-date" className="text-xs font-medium text-muted-foreground">
              Ngày báo cáo
            </Label>
            <Input
              id="saoke-email-report-date"
              type="date"
              value={reportDate}
              onChange={(event) => setReportDate(event.target.value)}
              className="h-9 w-44 tabular-nums sm:w-auto"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <Label className="text-xs font-medium text-muted-foreground">
                Người nhận (To) {to.length > 0 && <span className="font-normal">· {to.length}</span>}
              </Label>
              <Button
                type="button"
                variant="outline"
                className="h-8 px-3 text-xs"
                onClick={() => setConfigOpen(true)}
              >
                Thiết lập
              </Button>
            </div>
            <RecipientChips
              emails={to}
              empty="Chưa có người nhận — bấm Thiết lập để thêm."
            />

            {cc.length > 0 && (
              <div className="mt-3">
                <Label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  Người nhận (CC) · {cc.length}
                </Label>
                <RecipientChips emails={cc} empty="" />
              </div>
            )}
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
          <Button type="button" onClick={handleSend} disabled={!canSend}>
            {sendEmail.isPending ? 'Đang gửi...' : 'Gửi email'}
          </Button>
        </div>

        <SaokeRecipientsDialog open={configOpen} onOpenChange={setConfigOpen} />
      </DialogContent>
    </Dialog>
  );
}
