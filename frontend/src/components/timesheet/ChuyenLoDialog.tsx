import { useMemo, useState } from 'react';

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
import { ChevronDown, Download01 } from '@untitledui/icons';
import { useExportBulkTransfer } from '@/hooks/api/useBulkTransfer';
import { useProjects } from '@/hooks/api/useProjects';
import { useEmployees } from '@/hooks/api/useEmployees';
import { TimesheetMonthSelector } from '@/components/timesheet/TimesheetMonthSelector';
import { cn } from '@/lib/utils';

interface ChuyenLoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type CycleKind = 'weekly' | 'monthly';
type RangeKey = 'k1' | 'k2' | 'k3' | 'k4' | 'month' | 'custom';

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
 * Bộ lọc nâng cao narrows projects/employees.
 */
export function ChuyenLoDialog({ open, onOpenChange }: ChuyenLoDialogProps) {
  const [workMonth, setWorkMonth] = useState(currentWorkMonth);
  const [cycle, setCycle] = useState<CycleKind>('weekly');
  const [rangeKey, setRangeKey] = useState<RangeKey>(currentRangeKey);
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [projectIds, setProjectIds] = useState<number[]>([]);
  const [employeeIds, setEmployeeIds] = useState<number[]>([]);

  const exportBulk = useExportBulkTransfer();
  const projectsQuery = useProjects(open ? { pageSize: 500 } : undefined);
  const employeesQuery = useEmployees(open ? { pageSize: 500 } : undefined);

  const windows = useMemo(() => kyWindows(workMonth), [workMonth]);
  const [year, month] = workMonth.split('-').map(Number);
  const monthLast = new Date(year, month, 0).getDate();

  const effective = useMemo(() => {
    if (cycle === 'monthly') {
      return { from: `${workMonth}-01`, to: `${workMonth}-${pad2(monthLast)}` };
    }
    const win = windows.find((w) => w.key === rangeKey);
    if (win) return { from: win.from, to: win.to };
    if (customFrom && customTo) return { from: customFrom, to: customTo };
    return null;
  }, [cycle, workMonth, rangeKey, windows, customFrom, customTo, monthLast]);

  const rangeValid = !!effective && effective.from <= effective.to;
  const projects = projectsQuery.data?.data ?? [];
  const employees = employeesQuery.data?.data ?? [];

  const handleExport = async () => {
    if (!effective || !rangeValid) return;
    try {
      await exportBulk.mutateAsync({
        from_date: effective.from,
        to_date: effective.to,
        cycle,
        ...(projectIds.length > 0 ? { project_ids: projectIds } : {}),
        ...(employeeIds.length > 0 ? { employee_ids: employeeIds } : {}),
      });
      onOpenChange(false);
    } catch {
      // Error notification is owned by the hook; keep the dialog open to retry.
    }
  };

  const pickCycle = (kind: CycleKind) => {
    setCycle(kind);
    setRangeKey(kind === 'monthly' ? 'month' : currentRangeKey());
  };

  const toggleId = (list: number[], setList: (v: number[]) => void, id: number) => {
    setList(list.includes(id) ? list.filter((v) => v !== id) : [...list, id]);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg gap-0 overflow-hidden rounded-xl p-0 sm:max-w-lg">
        <div className="px-6 pt-5 pb-4">
          <DialogTitle className="text-base font-semibold text-foreground">Chuyển lô</DialogTitle>
          <DialogDescription className="mt-1 text-xs text-muted-foreground">
            Xuất Excel các dòng công đã duyệt chưa trả trong khoảng thời gian, rồi chuyển khoản qua app ngân hàng.
          </DialogDescription>
        </div>

        <div className="space-y-4 px-6 pb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Label className="text-xs font-medium text-muted-foreground">Chu kỳ trả lương</Label>
            <div className="inline-flex rounded-lg border border-border p-0.5">
              {(['weekly', 'monthly'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => pickCycle(kind)}
                  className={cn(
                    'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                    cycle === kind ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {kind === 'weekly' ? 'Lương tuần' : 'Lương tháng'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Label htmlFor="chuyen-lo-month" className="text-xs font-medium text-muted-foreground">
              Tháng
            </Label>
            <TimesheetMonthSelector
              value={workMonth}
              onChange={(m) => {
                setWorkMonth(m);
                if (cycle === 'weekly') setRangeKey(currentRangeKey());
              }}
              allowAll={false}
              className="sm:w-auto"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-medium text-muted-foreground">Khoảng thời gian</Label>
            {cycle === 'weekly' ? (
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
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setRangeKey('month')}
                  className={cn(
                    'rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors',
                    rangeKey === 'month'
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border text-muted-foreground hover:text-foreground',
                  )}
                >
                  Cả tháng {pad2(month)}/{year}
                </button>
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
            )}
            {rangeKey === 'custom' && (
              <div className="flex items-center gap-2">
                <Input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-9 flex-1 text-xs"
                  aria-label="Từ ngày"
                />
                <span className="text-xs text-muted-foreground">—</span>
                <Input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-9 flex-1 text-xs"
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
            <CollapsibleContent className="space-y-3 pt-3">
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">Dự án</p>
                <div className="max-h-32 space-y-1 overflow-y-auto pr-1">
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
              <div>
                <p className="mb-1.5 text-[11px] font-medium text-muted-foreground">Nhân viên</p>
                <div className="max-h-32 space-y-1 overflow-y-auto pr-1">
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
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border/60 px-6 py-4">
          <Button
            type="button"
            variant="ghost"
            className="text-muted-foreground"
            onClick={() => onOpenChange(false)}
          >
            Hủy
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
      </DialogContent>
    </Dialog>
  );
}
