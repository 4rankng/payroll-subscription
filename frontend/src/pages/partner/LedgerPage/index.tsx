import { useState } from 'react';
import { useLocation } from 'react-router-dom';

import { PageHeader } from '@/components/shared/PageHeader';
import { ConsolePanel } from '@/components/shared/console-panel';
import { TimesheetMonthSelector } from '@/components/timesheet/TimesheetMonthSelector';
import {
  PayrollReportEmailDialog,
  PayrollReportExportDialog,
} from '@/components/dialogs';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useLedgerBatches } from '@/hooks/api/useSaoke';
import { TransferFileLink } from '@/components/billing/TransferFileLink';
import { ledgerBatchStatus } from '@/components/billing/ledgerBatchStatus';
import { getConsoleKicker } from '@/lib/console';
import { formatDateTime, formatFullCurrency } from '@/utils/formatters';

const currentWorkMonth = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

/**
 * Sổ cái (admin/ketoan/giamdoc): company transfer-upload batches with the
 * money they settled, plus the sao kê export/email flows. The email dialog
 * owns the recipient config.
 */
const LedgerPage = () => {
  const location = useLocation();
  const [workMonth, setWorkMonth] = useState(currentWorkMonth);
  const [exportOpen, setExportOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);

  const { batches, isLoading, isError } = useLedgerBatches(workMonth);

  return (
    <div className="mx-auto max-w-[1280px] space-y-3 p-3 sm:p-4">
      <PageHeader
        title="Sổ cái"
        kicker={getConsoleKicker(location.pathname)}
        meta={`${workMonth === 'all' ? 'Tất cả các tháng' : `Tháng ${workMonth}`} · ${isLoading ? '…' : `${batches.length} file kết quả`}`}
        actions={[
          { label: 'Xuất sao kê', onClick: () => setExportOpen(true), variant: 'outline' },
          { label: 'Email Sao Kê', onClick: () => setEmailOpen(true) },
        ]}
      >
        <TimesheetMonthSelector
          value={workMonth}
          onChange={setWorkMonth}
          allowAll={false}
          className="lg:w-auto lg:shrink-0"
        />
      </PageHeader>

      <ConsolePanel
        kicker="CHUYỂN KHOẢN"
        title="File kết quả chuyển khoản"
        description={`Các lô đã tải lên ${workMonth === 'all' ? '(tất cả các tháng)' : `trong tháng ${workMonth}`}`}
        isFlush
      >
        <div className="overflow-x-auto">
          <Table variant="console">
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-56">File</TableHead>
                <TableHead>Ngày tải lên</TableHead>
                <TableHead>Kỳ</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead className="text-right">Thành công</TableHead>
                <TableHead className="text-right">Tổng số tiền</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={6} className="text-muted-foreground">
                    Đang tải...
                  </TableCell>
                </TableRow>
              )}
              {isError && (
                <TableRow>
                  <TableCell colSpan={6} className="text-destructive">
                    Không thể tải danh sách file. Hãy thử lại.
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && !isError && batches.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-muted-foreground">
                    Chưa có file kết quả chuyển khoản nào trong tháng này.
                  </TableCell>
                </TableRow>
              )}
              {!isLoading &&
                !isError &&
                batches.map((batch) => {
                  const status = ledgerBatchStatus(batch.status);
                  return (
                    <TableRow key={batch.id}>
                      <TableCell>
                        <TransferFileLink assetId={batch.asset_id} filename={batch.original_filename} />
                      </TableCell>
                      <TableCell>{formatDateTime(batch.created_at)}</TableCell>
                      <TableCell>Kỳ {batch.cycle}</TableCell>
                      <TableCell>
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </TableCell>
                      <TableCell className="num">{`${batch.matched_rows}/${batch.parsed_rows}`}</TableCell>
                      <TableCell className="num">{formatFullCurrency(batch.total_amount_vnd)}</TableCell>
                    </TableRow>
                  );
                })}
            </TableBody>
          </Table>
        </div>
      </ConsolePanel>

      <PayrollReportExportDialog open={exportOpen} onOpenChange={setExportOpen} />
      <PayrollReportEmailDialog open={emailOpen} onOpenChange={setEmailOpen} />
    </div>
  );
};

export default LedgerPage;
