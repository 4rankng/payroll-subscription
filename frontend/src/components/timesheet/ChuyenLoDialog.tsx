import { useEffect, useMemo, useRef, useState } from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { TagInput } from '@/components/ui/tag-input';
import { ChevronDown, Download01 } from '@untitledui/icons';
import { useExportBulkTransfer, useSendBulkTransferEmail, useBulkTransferRecipients, useImportBulkTransferResult, bulkTransferKeys } from '@/hooks/api/useBulkTransfer';
import { useProjects } from '@/hooks/api/useProjects';
import { useEmployees } from '@/hooks/api/useEmployees';
import { TimesheetMonthSelector } from '@/components/timesheet/TimesheetMonthSelector';
import { RecipientChips } from '@/components/dialogs/RecipientChips';
import { EmailRecipientsDialog } from '@/components/dialogs/EmailRecipientsDialog';
import { billingService, type BulkTransferImportResult } from '@/services/api/billing.service';
import type { Employee } from '@/types/api/employee.types';
import { validateEmail } from '@/utils/validators';
import { cn } from '@/lib/utils';

interface ChuyenLoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type RangeKey = 'k1' | 'k2' | 'k3' | 'k4' | 'custom';

const pad2 = (n: number): string => String(n).padStart(2, '0');

const currentWorkMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

/** Inclusive day window of one Kỳ: 1–7, 8–14, 15–21, 22–end. */
const kyWindows = (workMonth: string) => {
  const [year, month] = workMonth.split('-').map(Number);
  const last = new Date(year, month, 0).getDate();
  const defs = [
    { key: 'k1' as RangeKey, start: 1, end: 7 },
    { key: 'k2' as RangeKey, start: 8, end: 14 },
    { key: 'k3' as RangeKey, start: 15, end: 21 },
    { key: 'k4' as RangeKey, start: 22, end: last },
  ];
  return defs.map((w) => ({
    ...w,
    label: `${pad2(w.start)}/${month} – ${pad2(w.end)}/${month}`,
    from: `${workMonth}-${pad2(w.start)}`,
    to: `${workMonth}-${pad2(w.end)}`,
  }));
};

/** The Kỳ whose work window contains today, so the dialog opens pre-picked. */
const currentRangeKey = (): RangeKey => {
  const day = new Date().getDate();
  if (day <= 7) return 'k1';
  if (day <= 14) return 'k2';
  if (day <= 21) return 'k3';
  return 'k4';
};

/**
 * Chuyển lô (timesheet page): pick the payment window and download the MBank
 * bank file — every approved-but-unpaid timesheet row inside the window,
 * grouped per employee. The window presets follow the platform Kỳ work
 * windows (1–7, 8–14, 15–21, 22–end); Tùy chỉnh sets an arbitrary range and
 * Bộ lọc nâng cao narrows projects/employees. The same window can also be
 * emailed: To comes from the persisted mailing list configured via "Thiết
 * lập" (EmailRecipientsDialog); CC is editable here per send.
 */
export function ChuyenLoDialog({ open, onOpenChange }: ChuyenLoDialogProps) {
  const [workMonth, setWorkMonth] = useState(currentWorkMonth);
  const [rangeKey, setRangeKey] = useState<RangeKey>(currentRangeKey);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [projectIds, setProjectIds] = useState<number[]>([]);
  const [employeeIds, setEmployeeIds] = useState<number[]>([]);
  const [configOpen, setConfigOpen] = useState(false);
  const [ccDraft, setCcDraft] = useState<string[] | null>(null);
  const [importResult, setImportResult] = useState<BulkTransferImportResult | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const exportBulk = useExportBulkTransfer();
  const sendEmail = useSendBulkTransferEmail();
  const importMutation = useImportBulkTransferResult();
  const recipientsQuery = useBulkTransferRecipients(open);
  const projectsQuery = useProjects(open ? { pageSize: 500 } : undefined);
  const employeesQuery = useEmployees(open ? { pageSize: 500 } : undefined);

  const windows = useMemo(() => kyWindows(workMonth), [workMonth]);
  const [, month, yearLabel] = workMonth.split('-');

  const effective = useMemo(() => {
    const win = windows.find((w) => w.key === rangeKey);
    if (win) return { from: win.from, to: win.to };
    if (customFrom && customTo) return { from: customFrom, to: customTo };
    return null;
  }, [windows, rangeKey, customFrom, customTo]);

  const rangeValid = !!effective && effective.from <= effective.to;
  const projects = projectsQuery.data?.data ?? [];
  // The employees endpoint returns one row per project assignment — collapse
  // to unique people so the filter list never shows the same name twice.
  const employees = useMemo(() => {
    const seen = new Set<number>();
    const unique: Employee[] = [];
    for (const e of employeesQuery.data?.data ?? []) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      unique.push(e);
    }
    return unique;
  }, [employeesQuery.data]);
  const to = recipientsQuery.data?.to ?? [];
  const savedCc = recipientsQuery.data?.cc ?? [];
  const cc = ccDraft ?? savedCc;
  const canSendEmail = rangeValid && to.length > 0 && !sendEmail.isPending;

  // Re-prefill CC from the saved list every time the dialog opens.
  useEffect(() => {
    if (open) setCcDraft(null);
  }, [open]);

  const windowParams = () => ({
    from_date: effective?.from ?? '',
    to_date: effective?.to ?? '',
    ...(projectIds.length > 0 ? { project_ids: projectIds } : {}),
    ...(employeeIds.length > 0 ? { employee_ids: employeeIds } : {}),
  });

  const handleExport = async () => {
    if (!effective || !rangeValid) return;
    try {
      await exportBulk.mutateAsync(windowParams());
      onOpenChange(false);
    } catch {
      // Error notification is owned by the hook; keep the dialog open to retry.
    }
  };

  const handleSendEmail = async () => {
    if (!effective || !rangeValid) return;
    try {
      await sendEmail.mutateAsync({ ...windowParams(), to, cc });
      onOpenChange(false);
    } catch {
      // Error notification is owned by the hook; keep the dialog open to retry.
    }
  };

  const handleImportResult = async (file: File) => {
    try {
      const result = await importMutation.mutateAsync(file);
      setImportResult(result);
    } catch {
      // Error notification is owned by the hook; keep the dialog open to retry.
    }
  };

  const toggleId = (list: number[], setList: (v: number[]) => void, id: number) => {
    setList(list.includes(id) ? list.filter((v) => v !== id) : [...list, id]);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden rounded-xl p-0 sm:max-w-3xl">
        <div className="px-6 pt-5 pb-4">
          <DialogTitle className="text-base font-semibold text-foreground">Chuyển lô</DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">
            Xuất Excel các dòng công đã duyệt chưa trả trong khoảng thời gian, rồi chuyển khoản qua app ngân hàng.
          </DialogDescription>
        </div>

        <div className="space-y-4 px-6 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Label htmlFor="chuyen-lo-month" className="text-xs font-medium text-muted-foreground">
              Tháng
            </Label>
            <TimesheetMonthSelector
              value={workMonth}
              onChange={(m) => {
                setWorkMonth(m);
                setRangeKey(currentRangeKey());
              }}
              allowAll={false}
              className="sm:w-auto"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Khoảng thời gian</Label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
              {windows.map((w) => (
                <button
                  key={w.key}
                  type="button"
                  onClick={() => setRangeKey(w.key)}
                  className={cn(
                    'rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors',
                    rangeKey === w.key
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  {w.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setRangeKey('custom')}
                className={cn(
                  'rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors',
                  rangeKey === 'custom'
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                Tùy chỉnh
              </button>
            </div>
            {rangeKey === 'custom' && (
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-8 flex-1 text-xs"
                  aria-label="Từ ngày"
                />
                <span className="text-xs text-muted-foreground">—</span>
                <Input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-8 flex-1 text-xs"
                  aria-label="Đến ngày"
                />
              </div>
            )}
            {effective && rangeValid && (
              <p className="text-xs text-muted-foreground">
                {effective.from.split('-').reverse().join('/')} — {effective.to.split('-').reverse().join('/')}
              </p>
            )}
          </div>

          <Collapsible open={filtersOpen} onOpenChange={setFiltersOpen}>
            <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg border border-dashed border-border px-3.5 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground">
              <span>Bộ lọc nâng cao</span>
              <ChevronDown className={cn('h-4 w-4 transition-transform', filtersOpen && 'rotate-180')} />
            </CollapsibleTrigger>
            <CollapsibleContent className="grid gap-4 pt-3 sm:grid-cols-2">
              <div className="min-w-0">
                <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">Dự án</p>
                <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                  {projects.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 text-xs text-foreground">
                      <Checkbox
                        checked={projectIds.includes(p.id)}
                        onCheckedChange={() => toggleId(projectIds, setProjectIds, p.id)}
                      />
                      <span className="truncate">{p.name}</span>
                    </label>
                  ))}
                  {projects.length === 0 && (
                    <p className="text-[11px] text-muted-foreground">Không có dự án nào.</p>
                  )}
                </div>
              </div>
              <div className="min-w-0">
                <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">Nhân viên</p>
                <div className="max-h-44 space-y-1 overflow-y-auto pr-1">
                  {employees.map((e) => (
                    <label key={e.id} className="flex items-center gap-2 text-xs text-foreground">
                      <Checkbox
                        checked={employeeIds.includes(e.id)}
                        onCheckedChange={() => toggleId(employeeIds, setEmployeeIds, e.id)}
                      />
                      <span className="truncate">{e.fullname}</span>
                    </label>
                  ))}
                  {employees.length === 0 && (
                    <p className="text-[11px] text-muted-foreground">Không có nhân viên nào.</p>
                  )}
                </div>
              </div>
              {(projectIds.length > 0 || employeeIds.length > 0) && (
                <Button
                  type="button"
                  variant="ghost"
                  className="h-7 px-2 text-[11px] text-muted-foreground"
                  onClick={() => {
                    setProjectIds([]);
                    setEmployeeIds([]);
                  }}
                >
                  Xoá bộ lọc
                </Button>
              )}
            </CollapsibleContent>
          </Collapsible>

          <div className="space-y-3 border-t border-border/60 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs font-medium text-muted-foreground">
                Người nhận email (To) {to.length > 0 && <span className="font-normal">· {to.length}</span>}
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
            <div>
              <Label
                htmlFor="chuyen-lo-email-cc"
                className="mb-1.5 block text-xs font-medium text-muted-foreground"
              >
                CC (tùy chọn)
              </Label>
              <TagInput
                id="chuyen-lo-email-cc"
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

          {importResult && (
            <div className="space-y-1.5 rounded-lg border border-border/60 px-3.5 py-3">
              <p className="text-xs font-medium text-foreground">
                Kết quả nhập: {importResult.rows_matched} dòng khớp · {importResult.timesheets_paid} dòng công đã đánh dấu đã thanh toán · {importResult.already_paid} đã thanh toán trước đó
              </p>
              {importResult.failures.length > 0 && (
                <ul className="space-y-0.5">
                  {importResult.failures.map((f, i) => (
                    <li key={`${f.row}-${i}`} className="text-[11px] text-destructive">
                      Dòng {f.row}: {f.reason}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-6 py-4">
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground"
            onClick={() => onOpenChange(false)}
          >
            Hủy
          </Button>
          <div className="flex gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleImportResult(file);
              }}
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={importMutation.isPending}
            >
              {importMutation.isPending ? 'Đang nhập...' : 'Nhập kết quả'}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleSendEmail}
              disabled={!canSendEmail}
            >
              {sendEmail.isPending ? 'Đang gửi...' : 'Gửi email'}
            </Button>
            <Button
              type="button"
              onClick={handleExport}
              disabled={exportBulk.isPending || !rangeValid}
            >
              <Download01 className="mr-1.5 h-4 w-4" />
              {exportBulk.isPending ? 'Đang xuất...' : 'Xuất Excel'}
            </Button>
          </div>
        </div>

        <EmailRecipientsDialog
          open={configOpen}
          onOpenChange={setConfigOpen}
          recipientsQuery={recipientsQuery}
          saveRecipients={(params) => billingService.updateBulkTransferRecipients(params)}
          cacheKey={bulkTransferKeys.recipients}
          description="Danh sách lưu vào hệ thống và dùng cho mọi lần gửi chuyển lô."
          idPrefix="chuyen-lo-recipients"
        />
      </DialogContent>
    </Dialog>
  );
}
