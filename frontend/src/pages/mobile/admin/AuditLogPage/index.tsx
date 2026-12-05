import { ErrorState } from "@/components/ui/error-state";
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
// UU PRO restyle (W13c): lucide → verified @untitledui/icons; daisyUI
// ct-btn chrome replaced with equivalent utility classes.
import { Check, Clipboard, FilterLines, XClose } from '@untitledui/icons';
import { useAuditLogList, type AuditLogFilters } from '@/hooks/audit/useAuditLogList';
import { formatInt } from '@/utils/formatters';
import { getConsoleKicker } from '@/lib/console';
import { AuditLogCard, AuditLogCardSkeleton } from '../../../admin/AuditLogPage/AuditLogCard';
import { AuditLogDetailSheet } from '../../../admin/AuditLogPage/AuditLogDetailSheet';
import { MobilePageShell } from '@/components/shared/MobilePageShell';
import { MobilePageHeader } from '@/components/shared/MobilePageHeader';
import { MobileSectionHeader } from '@/components/shared/MobileSectionHeader';
import { EmptyState } from '@/components/shared/EmptyState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { VIETNAMESE_AUDIT_LABELS } from '@/types/api/audit.types';
import { cn } from '@/lib/utils';

const ALL_ACTIONS = Object.keys(VIETNAMESE_AUDIT_LABELS.actions) as string[];
const ALL_ENTITY_TYPES = Object.keys(VIETNAMESE_AUDIT_LABELS.entities) as string[];

/** Tappable multi-select chip row for a filter dimension. */
function FilterChipGroup({
  options,
  selected,
  labels,
  onToggle,
}: {
  options: string[];
  selected: string[];
  labels: Record<string, string>;
  onToggle: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((opt) => {
        const isActive = selected.includes(opt);
        return (
          <button
            key={opt}
            type="button"
            onClick={() => onToggle(opt)}
            className={cn(
              'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors touch-manipulation active:scale-95',
              isActive
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-utility-gray-300 bg-card text-fg-secondary',
            )}
          >
            {isActive && <Check className="h-3 w-3" />}
            {labels[opt] ?? opt}
          </button>
        );
      })}
    </div>
  );
}

export default function AuditLogPageMobile() {
  const location = useLocation();
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  const {
    filters,
    setFilters,
    toggleAction,
    toggleEntity,
    reset,
    activeCount,
    selectedLogId,
    setSelectedLogId,
    logs,
    totalRecords,
    isLoading,
    isError,
    isFetchNextPageError,
    refetch,
    isFetchingNextPage,
    fetchNextPage,
    observerRef,
  } = useAuditLogList();

  return (
    <MobilePageShell>
      <MobilePageHeader
        title="Nhật ký hoạt động"
        icon={Clipboard}
        kicker={getConsoleKicker(location.pathname)}
        subtitle={
          !isLoading && totalRecords > 0
            ? `${formatInt(totalRecords)} bản ghi`
            : undefined
        }
        actions={
          <button
            type="button"
            className="inline-flex h-11 min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-utility-gray-300 bg-card px-3 text-xs font-semibold text-fg-secondary shadow-none"
            onClick={() => setIsFilterOpen(true)}
          >
            <FilterLines className="h-3.5 w-3.5" />
            Lọc
            {activeCount > 0 && (
              <Badge className="h-5 min-w-5 border-0 bg-primary px-1 text-xs text-primary-foreground">
                {activeCount}
              </Badge>
            )}
          </button>
        }
      />

      {/* Active-filter summary chips (shown only when filtering) */}
      {activeCount > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-4 pb-2 pt-3">
          {filters.fromDate && (
            <Badge variant="secondary" className="gap-1 text-xs">
              Từ {filters.fromDate}
            </Badge>
          )}
          {filters.toDate && (
            <Badge variant="secondary" className="gap-1 text-xs">
              Đến {filters.toDate}
            </Badge>
          )}
          {(filters.action ?? []).map((a) => (
            <Badge key={a} variant="secondary" className="gap-1 text-xs">
              {(VIETNAMESE_AUDIT_LABELS.actions as Record<string, string>)[a] ??
                a}
            </Badge>
          ))}
          {(filters.entityType ?? []).map((et) => (
            <Badge key={et} variant="secondary" className="gap-1 text-xs">
              {(VIETNAMESE_AUDIT_LABELS.entities as Record<string, string>)[et] ??
                et}
            </Badge>
          ))}
          <button
            onClick={reset}
            className="inline-flex min-h-11 items-center gap-1 px-1 text-xs font-semibold text-fg-error-primary active:opacity-70"
          >
            <XClose className="h-3 w-3" />
            Xóa lọc
          </button>
        </div>
      )}

      {isError && (
        <div role="alert">
          <ErrorState
            message={isFetchNextPageError
              ? "Không thể tải thêm nhật ký. Các bản ghi đã tải vẫn được giữ lại."
              : "Không thể tải nhật ký hoạt động. Vui lòng thử lại."}
            onRetry={() => void (isFetchNextPageError ? fetchNextPage() : refetch())}
            className="px-4"
          />
        </div>
      )}

      <div className="flex flex-col gap-3 p-4">
        {isLoading ? (
          <>
            {Array.from({ length: 6 }).map((_, i) => (
              <AuditLogCardSkeleton key={i} />
            ))}
          </>
        ) : logs.length === 0 && isError ? null : logs.length === 0 ? (
          <EmptyState
            icon={Clipboard}
            title="Không có bản ghi nào"
            description={
              activeCount > 0
                ? 'Không có bản ghi khớp với bộ lọc hiện tại'
                : 'Chưa có nhật ký hoạt động'
            }
          />
        ) : (
          <>
            {logs.map((log) => (
              <AuditLogCard key={log.id} log={log} onClick={setSelectedLogId} compact />
            ))}
            {isFetchingNextPage && (
              <>
                {Array.from({ length: 3 }).map((_, i) => (
                  <AuditLogCardSkeleton key={i} />
                ))}
              </>
            )}
            {!isError && <div ref={observerRef} className="h-1" />}
          </>
        )}
      </div>

      {/* Filter sheet */}
      <Sheet open={isFilterOpen} onOpenChange={setIsFilterOpen}>
        <SheetContent
          side="bottom"
          className="flex h-auto max-h-[90dvh] flex-col overflow-hidden rounded-t-2xl p-0"
          title="Bộ lọc nhật ký"
          description="Thu hẹp kết quả theo thời gian, hành động và đối tượng"
        >
          <div className="flex justify-center pt-3">
            <div className="h-1.5 w-12 rounded-full bg-utility-gray-300" />
          </div>
          <SheetHeader className="px-5 pb-3 pt-4 text-left">
            <SheetTitle className="text-xl font-bold tracking-tight text-fg-primary">
              Bộ lọc nhật ký
            </SheetTitle>
            <p className="text-sm font-medium text-fg-tertiary">
              Thu hẹp kết quả theo thời gian, hành động và đối tượng
            </p>
          </SheetHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(env(safe-area-inset-bottom)+1.25rem)]">
            {/* Date range */}
            <div className="mb-5">
              <MobileSectionHeader icon={Clipboard} title="Khoảng thời gian" />
              <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor="audit-from-date" className="mb-1 block text-xs font-medium text-fg-tertiary">
                    Từ ngày
                  </label>
                  <Input
                    type="date"
                    id="audit-from-date"
                    value={filters.fromDate ?? ''}
                    onChange={(e) =>
                      setFilters({
                        ...filters,
                        fromDate: e.target.value || undefined,
                      })
                    }
                    className="h-11 w-full text-sm"
                  />
                </div>
                <div className="min-w-0">
                  <label htmlFor="audit-to-date" className="mb-1 block text-xs font-medium text-fg-tertiary">
                    Đến ngày
                  </label>
                  <Input
                    type="date"
                    id="audit-to-date"
                    value={filters.toDate ?? ''}
                    onChange={(e) =>
                      setFilters({
                        ...filters,
                        toDate: e.target.value || undefined,
                      })
                    }
                    className="h-11 w-full text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Action multi-select */}
            <div className="mb-5">
              <MobileSectionHeader icon={Clipboard} title="Hành động" />
              <FilterChipGroup
                options={ALL_ACTIONS}
                selected={filters.action ?? []}
                labels={VIETNAMESE_AUDIT_LABELS.actions as Record<string, string>}
                onToggle={toggleAction}
              />
            </div>

            {/* Entity type multi-select */}
            <div className="mb-5">
              <MobileSectionHeader icon={Clipboard} title="Đối tượng" />
              <FilterChipGroup
                options={ALL_ENTITY_TYPES}
                selected={filters.entityType ?? []}
                labels={
                  VIETNAMESE_AUDIT_LABELS.entities as Record<string, string>
                }
                onToggle={toggleEntity}
              />
            </div>

            <div className="grid grid-cols-1 gap-2 pt-2 min-[380px]:grid-cols-2">
              <Button
                variant="outline"
                className="h-11 w-full border-utility-gray-300"
                onClick={reset}
                disabled={activeCount === 0}
              >
                Xóa bộ lọc
              </Button>
              <Button
                className="btn-admin-primary h-11 w-full"
                onClick={() => setIsFilterOpen(false)}
              >
                Xem {totalRecords > 0 ? `${totalRecords.toLocaleString('vi-VN')} kết quả` : 'kết quả'}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <AuditLogDetailSheet
        logId={selectedLogId}
        onClose={() => setSelectedLogId(null)}
      />
    </MobilePageShell>
  );
}
