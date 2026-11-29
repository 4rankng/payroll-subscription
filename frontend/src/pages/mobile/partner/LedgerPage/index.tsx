import { useState } from 'react';

import { MobilePageShell, MobileSurface } from '@/components/shared/MobilePageShell';
import { MobilePageHeader } from '@/components/shared/MobilePageHeader';
import {
  PayrollReportEmailDialog,
  PayrollReportExportDialog,
} from '@/components/dialogs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useLedgerBatches } from '@/hooks/api/useSaoke';
import { TransferFileLink } from '@/components/billing/TransferFileLink';
import { ledgerBatchStatus } from '@/components/billing/ledgerBatchStatus';
import { formatDateTime, formatFullCurrency } from '@/utils/formatters';

const currentWorkMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Sổ cái mobile: same data and actions as the desktop page —
 * transfer batches and sao kê export/email. The email dialog owns the
 * recipient config.
 */
const LedgerPageMobile = () => {
  const [workMonth, setWorkMonth] = useState(currentWorkMonth);
  const [exportOpen, setExportOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);

  const { batches, isLoading, isError } = useLedgerBatches(workMonth);

  return (
    <MobilePageShell>
      <MobilePageHeader
        title="Sổ cái"
        subtitle={`${workMonth === 'all' ? 'Tất cả các tháng' : `Tháng ${workMonth}`} · ${isLoading ? '…' : `${batches.length} file kết quả`}`}
        month={{ value: workMonth, onChange: setWorkMonth, allowAll: false }}
      />

      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 w-full sm:min-h-9"
            onClick={() => setExportOpen(true)}
          >
            Xuất sao kê
          </Button>
          <Button
            type="button"
            className="min-h-11 w-full sm:min-h-9"
            onClick={() => setEmailOpen(true)}
          >
            Email Sao Kê
          </Button>
        </div>

        <MobileSurface>
          <div className="space-y-3 p-3">
            <div>
              <p className="console-kicker">CHUYỂN KHOẢN</p>
              <h2 className="font-display text-[13px] font-semibold text-foreground">
                File kết quả chuyển khoản
              </h2>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Các lô đã tải lên trong tháng {workMonth}
              </p>
            </div>

            {isLoading && <p className="text-sm text-muted-foreground">Đang tải...</p>}
            {isError && (
              <p className="text-sm text-destructive">Không thể tải danh sách file. Hãy thử lại.</p>
            )}
            {!isLoading && !isError && batches.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Chưa có file kết quả chuyển khoản nào trong tháng này.
              </p>
            )}
            {!isLoading &&
              !isError &&
              batches.map((batch) => {
                const status = ledgerBatchStatus(batch.status);
                return (
                  <div key={batch.id} className="space-y-1.5 border-b border-border/70 pb-3 last:border-b-0 last:pb-0">
                    <TransferFileLink
                      assetId={batch.asset_id}
                      filename={batch.original_filename}
                      className="text-sm font-semibold"
                    />
                    <dl className="space-y-1 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-xs text-muted-foreground">Trạng thái</dt>
                        <dd>
                          <Badge variant={status.variant}>{status.label}</Badge>
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-xs text-muted-foreground">Ngày tải lên</dt>
                        <dd className="text-right text-foreground">{formatDateTime(batch.created_at)}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-xs text-muted-foreground">Kỳ</dt>
                        <dd className="text-right text-foreground">Kỳ {batch.cycle}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-xs text-muted-foreground">Thành công</dt>
                        <dd className="console-value text-right text-foreground">
                          {batch.matched_rows}/{batch.parsed_rows}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-xs text-muted-foreground">Tổng số tiền</dt>
                        <dd className="console-value text-right font-semibold text-foreground">
                          {formatFullCurrency(batch.total_amount_vnd)}
                        </dd>
                      </div>
                    </dl>
                  </div>
                );
              })}
          </div>
        </MobileSurface>
      </div>

      <PayrollReportExportDialog open={exportOpen} onOpenChange={setExportOpen} />
      <PayrollReportEmailDialog open={emailOpen} onOpenChange={setEmailOpen} />
    </MobilePageShell>
  );
};

export default LedgerPageMobile;
