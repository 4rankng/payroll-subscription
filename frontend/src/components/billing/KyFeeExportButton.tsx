import { useState } from 'react';
import { Download } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { getXLSX } from '@/lib/xlsx-loader';
import { showErrorNotification } from '@/utils/error-handler';
import { DEFAULT_KY_PERIOD, type KyPeriod } from '@/utils/ky-summary-period';

/** One month row of the fee table export: label + per-Kỳ counts + totals. */
export interface KyFeeExportRow {
  label: string;
  kyCounts: number[];
  employeeKyTotal: number;
  feeVnd: number;
}

export interface KyFeeExportTotal {
  kyCounts: number[];
  employeeKyTotal: number;
  feeVnd: number;
}

interface KyFeeExportButtonProps {
  rows: KyFeeExportRow[];
  total: KyFeeExportTotal;
  period: KyPeriod;
  className?: string;
}

const EXPORT_HEADERS = ['Tháng', 'Kỳ 1', 'Kỳ 2', 'Kỳ 3', 'Kỳ 4', 'Tổng', 'Phí tháng (₫)'];

/**
 * PAYSUB-156: export the Tổng quan fee table exactly as shown — the rows of
 * the selected period (12 tháng gần nhất or one year) plus the Tổng cộng
 * footer — to .xlsx client-side via the lazy SheetJS loader; no backend
 * endpoint involved. Numbers export raw so Excel keeps them numeric.
 */
export function KyFeeExportButton({ rows, total, period, className }: KyFeeExportButtonProps) {
  const [isExporting, setIsExporting] = useState(false);

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const XLSX = await getXLSX();
      const aoa: (string | number)[][] = [
        EXPORT_HEADERS,
        ...rows.map((row) => [row.label, ...row.kyCounts, row.employeeKyTotal, row.feeVnd]),
        ['Tổng cộng', ...total.kyCounts, total.employeeKyTotal, total.feeVnd],
      ];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(aoa), 'Phí theo tháng');
      const scope = period === DEFAULT_KY_PERIOD ? '12-thang-gan-nhat' : period;
      XLSX.writeFile(workbook, `phi-thang-${scope}.xlsx`);
    } catch (error) {
      showErrorNotification(error instanceof Error ? error : new Error('Xuất Excel thất bại.'));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      className={className}
      onClick={() => void handleExport()}
      disabled={isExporting || rows.length === 0}
    >
      <Download className="mr-1.5 size-3.5" aria-hidden="true" />
      {isExporting ? 'Đang xuất...' : 'Xuất Excel'}
    </Button>
  );
}
