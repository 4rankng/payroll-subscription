import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronDown, ChevronUp, X } from 'lucide-react';
import { ImportMobilesModal } from '@/components/modals/ImportMobilesModal';
import { MissingMobileSection } from '@/components/employees/MissingMobileSection';
import { ApprovalRequestsCard } from '@/components/partner-dashboard/ApprovalRequestsCard';
import { useMissingMobile, useDuplicateMobiles } from '@/hooks/employees/useMissingMobile';
import { useTimesheetSummary } from '@/hooks/api/useTimesheets';
import { canPartnerManageProject } from '@/lib/permissions';
import { formatInt } from '@/utils/formatters';
import { cn } from '@/lib/utils';
import type { Employee } from '@/types/api/employee.types';

// Same dismissal contract as MissingMobileSection: hide the phone warning
// until the counts change.
const DISMISS_STORAGE_KEY = 'payroll:missing-mobile-dismissed';

interface MobileWarningStripProps {
  onEmployeeFixClick?: (employee: Employee) => void;
}

/**
 * PAYSUB-131: the two dashboard warning banners merge into ONE 40px strip —
 * "Thiếu SĐT 100 · Trùng 69 → Nhập SĐT" and "1.716 chờ duyệt → Xem" — so the
 * KPI cards sit above the fold. The chevron expands the phone-warning detail
 * and the approval card in place.
 */
export function MobileWarningStrip({ onEmployeeFixClick }: MobileWarningStripProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [importMobilesOpen, setImportMobilesOpen] = useState(false);

  const { employees: missingEmployees } = useMissingMobile();
  const { totalEmployees: duplicateTotal } = useDuplicateMobiles();
  const summary = useTimesheetSummary();
  const pending = summary.data?.pendingApproval ?? 0;

  const missingCount = missingEmployees.length;
  const countsSignature = `${missingCount}:${duplicateTotal}`;
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(DISMISS_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const phoneDismissed = dismissedSignature === countsSignature;

  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, countsSignature);
    } catch {
      // Storage unavailable — the dismissal just won't survive a reload.
    }
    setDismissedSignature(countsSignature);
  }, [countsSignature]);

  const showPhones = (missingCount > 0 || duplicateTotal > 0) && !phoneDismissed;
  const showApprovals = pending > 0;

  if (!showPhones && !showApprovals) return null;

  return (
    <div className="overflow-hidden rounded-xl border border-border/70 bg-white dark:bg-card">
      <div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1">
        {showPhones && (
          <div className="flex flex-1 items-center gap-1.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-amber-100 text-amber-700">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <p className="whitespace-nowrap text-[11px] font-semibold tabular-nums text-amber-900">
              {[
                missingCount > 0 && `Thiếu SĐT ${formatInt(missingCount)}`,
                duplicateTotal > 0 && `Trùng ${formatInt(duplicateTotal)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <button
              type="button"
              onClick={dismiss}
              aria-label="Ẩn cảnh báo cho đến khi số liệu thay đổi"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {showPhones && showApprovals && (
          <span className="h-4 w-px shrink-0 bg-border" aria-hidden="true" />
        )}

        {showApprovals && (
          <div className="flex min-w-0 items-center gap-1.5">
            <p className="min-w-0 truncate text-[11px] text-muted-foreground">
              <span className="font-semibold tabular-nums text-foreground">{formatInt(pending)}</span>{' '}
              chờ duyệt
            </p>
            <Link
              to="/timesheet"
              className="shrink-0 rounded-md border border-border bg-card px-1.5 py-0.5 text-[11px] font-semibold text-foreground hover:bg-muted"
            >
              Xem
            </Link>
          </div>
        )}

        {showPhones && (
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? 'Thu gọn chi tiết' : 'Mở rộng chi tiết'}
            className="ml-auto flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {isExpanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      {isExpanded && showPhones && (
        <div className="space-y-2 border-t border-border/70 p-2">
          {/* PAYSUB-58: "Nhập SĐT" lives in the expanded view only — the
              collapsed line stays counts + dismiss so it never wraps. */}
          {canPartnerManageProject() && (
            <button
              type="button"
              onClick={() => setImportMobilesOpen(true)}
              className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 outline-amber-600 hover:bg-amber-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
            >
              Nhập SĐT
            </button>
          )}
          <MissingMobileSection embedded onEmployeeClick={onEmployeeFixClick} />
          {showApprovals && <ApprovalRequestsCard />}
        </div>
      )}

      <ImportMobilesModal
        open={importMobilesOpen}
        onClose={() => setImportMobilesOpen(false)}
      />
    </div>
  );
}
