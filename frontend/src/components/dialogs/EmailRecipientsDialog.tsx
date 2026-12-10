import { useEffect, useRef, useState } from 'react';
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { TagInput } from '@/components/ui/tag-input';
import type { EmailRecipients } from '@/services/api/billing.service';
import { validateEmail } from '@/utils/validators';

interface EmailRecipientsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The mailing-list query the owning send dialog already holds. */
  recipientsQuery: UseQueryResult<EmailRecipients, Error>;
  /** Persist the edited lists; resolves with the saved lists. */
  saveRecipients: (params: { to: string[]; cc: string[] }) => Promise<EmailRecipients>;
  /** Query key the saved lists are cached under. */
  cacheKey: readonly unknown[];
  description: string;
  /** Prefix for the To/CC input ids so simultaneous dialogs stay unique. */
  idPrefix: string;
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/**
 * Thiết lập người nhận email: the To/CC lists live in backend settings and
 * are the single source every send of their feature uses. Shared by the sao
 * kê and Chuyển lô dialogs. Every edit auto-saves — debounced while typing,
 * flushed when the dialog closes. Chips drag between To and CC.
 */
export function EmailRecipientsDialog({
  open,
  onOpenChange,
  recipientsQuery,
  saveRecipients,
  cacheKey,
  description,
  idPrefix,
}: EmailRecipientsDialogProps) {
  const queryClient = useQueryClient();

  const [to, setTo] = useState<string[]>([]);
  const [cc, setCc] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [dragFrom, setDragFrom] = useState<'to' | 'cc' | null>(null);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Prefill from the persisted lists each open until the user edits them.
  useEffect(() => {
    if (!open) {
      setDirty(false);
      setSaveState('idle');
      setDragFrom(null);
      return;
    }
    if (dirtyRef.current) return;
    setTo(recipientsQuery.data?.to ?? []);
    setCc(recipientsQuery.data?.cc ?? []);
  }, [open, recipientsQuery.data]);

  // Auto-save: debounced after the last change; queries stay disabled while
  // the dialog is closed so the flush below is the only closer-time write.
  useEffect(() => {
    if (!open || !dirty) return;
    setSaveState('saving');
    const timer = setTimeout(() => {
      saveRecipients({ to, cc })
        .then((saved) => {
          queryClient.setQueryData(cacheKey, saved);
          setSaveState('saved');
        })
        .catch(() => setSaveState('error'));
    }, 800);
    return () => clearTimeout(timer);
  }, [open, dirty, to, cc, queryClient, saveRecipients, cacheKey]);

  const flushPendingSave = () => {
    if (!dirtyRef.current) return;
    saveRecipients({ to, cc })
      .then((saved) => queryClient.setQueryData(cacheKey, saved))
      .catch(() => {});
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) flushPendingSave();
    onOpenChange(next);
  };

  const markChanged = () => setDirty(true);

  const moveToken = (target: 'to' | 'cc', token: string) => {
    const from = dragFrom;
    setDragFrom(null);
    if (from === target) return;
    if (target === 'to') {
      if (to.includes(token)) return;
      setCc((current) => current.filter((existing) => existing !== token));
      setTo((current) => [...current, token]);
    } else {
      if (cc.includes(token)) return;
      setTo((current) => current.filter((existing) => existing !== token));
      setCc((current) => [...current, token]);
    }
    markChanged();
  };

  const statusText =
    saveState === 'saving'
      ? 'Đang lưu…'
      : saveState === 'saved'
        ? 'Đã lưu vào hệ thống.'
        : saveState === 'error'
          ? 'Chưa lưu được — chỉnh sửa thêm để thử lại.'
          : 'Mọi thay đổi được lưu tự động vào hệ thống.';

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden rounded-xl p-0 sm:max-w-lg">
        <div className="px-6 pt-5 pb-1">
          <DialogTitle className="text-base font-semibold text-foreground">
            Thiết lập người nhận
          </DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">
            {description}
          </DialogDescription>
        </div>

        <div className="grid gap-4 px-6 pb-5 sm:grid-cols-2">
          <div>
            <Label
              htmlFor={`${idPrefix}-to`}
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
            >
              Người nhận (To) {to.length > 0 && <span className="font-normal">· {to.length}</span>}
            </Label>
            <TagInput
              id={`${idPrefix}-to`}
              value={to}
              onChange={(next) => {
                setTo(next);
                markChanged();
              }}
              onTokenDragStart={() => setDragFrom('to')}
              onTokenDrop={(token) => moveToken('to', token)}
              validateToken={validateEmail}
              invalidTokenMessage={(token) => `"${token}" không phải email hợp lệ`}
              placeholder="Nhập email..."
            />
            <p className="mt-1.5 text-[11px] leading-4 text-muted-foreground">
              Kéo chip sang ô bên cạnh để chuyển To ↔ CC.
            </p>
          </div>

          <div>
            <Label
              htmlFor={`${idPrefix}-cc`}
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
            >
              Người nhận (CC) {cc.length > 0 && <span className="font-normal">· {cc.length}</span>}
            </Label>
            <TagInput
              id={`${idPrefix}-cc`}
              value={cc}
              onChange={(next) => {
                setCc(next);
                markChanged();
              }}
              onTokenDragStart={() => setDragFrom('cc')}
              onTokenDrop={(token) => moveToken('cc', token)}
              validateToken={validateEmail}
              invalidTokenMessage={(token) => `"${token}" không phải email hợp lệ`}
              placeholder="Nhập email..."
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border/60 px-6 py-4">
          <p
            role="status"
            className={
              saveState === 'error'
                ? 'text-xs text-destructive'
                : 'text-xs text-muted-foreground'
            }
          >
            {statusText}
          </p>
          <Button type="button" onClick={() => handleOpenChange(false)}>
            Đóng
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
