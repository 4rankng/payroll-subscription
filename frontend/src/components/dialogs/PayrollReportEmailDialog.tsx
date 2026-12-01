import { useEffect, useState } from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { TagInput } from '@/components/ui/tag-input';
import {
  useSaokeRecipients,
  useSaokeSummary,
  useSendSaokeEmail,
} from '@/hooks/api/useSaoke';
import { validateEmail } from '@/utils/validators';
import { TimesheetMonthSelector } from '@/components/timesheet/TimesheetMonthSelector';
import { SaokePreviewPanel } from '@/components/dialogs/SaokePreviewPanel';
import { SaokeRecipientsDialog } from '@/components/dialogs/SaokeRecipientsDialog';

interface PayrollReportEmailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const currentWorkMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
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
 * Gửi sao kê qua email: pick the kỳ lương month, review the always-visible
 * statement preview, then send. To comes from the persisted recipient list
 * configured via "Thiết lập" (SaokeRecipientsDialog); CC is editable here per
 * send and prefills from the saved CC list.
 */
export function PayrollReportEmailDialog({ open, onOpenChange }: PayrollReportEmailDialogProps) {
  const [workMonth, setWorkMonth] = useState(currentWorkMonth);
  const [configOpen, setConfigOpen] = useState(false);
  const [ccDraft, setCcDraft] = useState<string[] | null>(null);

  const recipientsQuery = useSaokeRecipients();
  const sendEmail = useSendSaokeEmail();
  const summaryQuery = useSaokeSummary(workMonth, open);

  const to = recipientsQuery.data?.to ?? [];
  const savedCc = recipientsQuery.data?.cc ?? [];
  const cc = ccDraft ?? savedCc;
  const canSend = to.length > 0 && !sendEmail.isPending;

  // Re-prefill CC from the saved list every time the dialog opens.
  useEffect(() => {
    if (open) setCcDraft(null);
  }, [open]);

  const handleSend = async () => {
    try {
      await sendEmail.mutateAsync({
        work_month: workMonth,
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
            Chọn kỳ lương, xem số tiền theo từng dự án rồi gửi cho người nhận đã lưu.
          </DialogDescription>
        </div>

        <div className="space-y-5 px-6 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Label htmlFor="saoke-email-work-month" className="text-xs font-medium text-muted-foreground">
              Kỳ lương
            </Label>
            <TimesheetMonthSelector
              value={workMonth}
              onChange={setWorkMonth}
              allowAll={false}
              className="sm:w-auto"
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

            <div className="mt-3">
              <Label
                htmlFor="saoke-email-cc"
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                CC (tùy chọn)
              </Label>
              <TagInput
                id="saoke-email-cc"
                value={cc}
                onChange={(next) => setCcDraft(next)}
                validateToken={validateEmail}
                invalidTokenMessage={(token) => `"${token}" không phải email hợp lệ`}
                placeholder="Nhập email..."
              />
              <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
                Chỉ dùng cho lần gửi này.
              </p>
            </div>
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
