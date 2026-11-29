import { formatFullCurrency } from '@/utils/formatters';
import type { SaokeStatementSummary } from '@/services/api/billing.service';

interface SaokePreviewPanelProps {
  /** Statement summary for the picked month; undefined while loading/errored. */
  summary: SaokeStatementSummary | undefined;
  isLoading: boolean;
}

/**
 * The "Xem trước" block shared by the export and email dialogs: the
 * statement's per-project kỳ lương windows and amounts — the CHI TIẾT GIAO
 * DỊCH layout of the exported workbook, one row per project.
 */
export function SaokePreviewPanel({ summary, isLoading }: SaokePreviewPanelProps) {
  return (
    <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
      <p className="console-kicker">Xem trước</p>
      {isLoading && <p className="text-sm text-muted-foreground">Đang tải...</p>}
      {!isLoading && !summary && (
        <p className="text-sm text-muted-foreground">Không thể tải dữ liệu xem trước. Hãy thử lại.</p>
      )}
      {summary && (
        <>
          <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-1.5 pr-2 text-left font-medium">STT</th>
                <th className="py-1.5 pr-2 text-left font-medium">Kỳ lương từ</th>
                <th className="py-1.5 pr-2 text-left font-medium">Đến</th>
                <th className="py-1.5 pr-2 text-left font-medium">Dự án</th>
                <th className="py-1.5 text-right font-medium">Số tiền</th>
              </tr>
            </thead>
            <tbody>
              {summary.groups.map((group, index) => (
                <tr key={group.project_id} className="border-b border-border/60 last:border-b-0">
                  <td className="py-1.5 pr-2 text-muted-foreground">{index + 1}</td>
                  <td className="py-1.5 pr-2 text-foreground">{group.window_from}</td>
                  <td className="py-1.5 pr-2 text-foreground">{group.window_to}</td>
                  <td className="break-words py-1.5 pr-2 text-foreground">{group.project_name}</td>
                  <td className="py-1.5 text-right text-foreground">
                    {formatFullCurrency(group.amount)}
                  </td>
                </tr>
              ))}
              {summary.groups.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-2 text-muted-foreground">
                    Chưa có giao dịch nào trong kỳ này.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t border-border">
                <td colSpan={4} className="py-1.5 text-right font-semibold text-foreground">
                  Tổng cộng
                </td>
                <td className="py-1.5 text-right font-semibold text-foreground">
                  {formatFullCurrency(summary.total)}
                </td>
              </tr>
            </tfoot>
          </table>
          </div>
          <p className="text-xs leading-4 text-muted-foreground">
            Kỳ lương tháng {summary.work_month} — mỗi dự án theo cửa sổ kỳ lương của riêng dự án
            đó.
          </p>
        </>
      )}
    </div>
  );
}
