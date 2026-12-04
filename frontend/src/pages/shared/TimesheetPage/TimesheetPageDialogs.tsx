import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ChuyenLoDialog } from "@/components/timesheet/ChuyenLoDialog";
import { NhapKQDialog } from "@/components/timesheet/NhapKQDialog";
import { BCCUploadModal } from "@/components/timesheet/BCCUploadModal";
import { UploadHistorySheet } from "@/components/timesheet/UploadHistorySheet";
import { RejectUnpaidTimesheetsDialog } from "@/components/timesheet/RejectUnpaidTimesheetsDialog";
import type { TimesheetSummary } from "@/types/api/timesheet.types";

/**
 * Dialog wiring for the shared /timesheet page: BCC upload flows, partner
 * bulk review confirms, ketoan transfer dialogs and the admin global
 * approve/reset/reject dialogs. Open/close state stays in the page.
 */
export interface TimesheetPageDialogsProps {
  // BCC upload + history
  bccUploadOpen: boolean;
  setBccUploadOpen: (open: boolean) => void;
  bccHistoryOpen: boolean;
  setBccHistoryOpen: (open: boolean) => void;
  selectedProjectId: number;
  projects: { id: number; code: string; name: string }[];

  // Filter-scoped bulk review (quanly/ketoan)
  bulkApproveOpen: boolean;
  setBulkApproveOpen: (open: boolean) => void;
  bulkRejectOpen: boolean;
  setBulkRejectOpen: (open: boolean) => void;
  bulkRejectReason: string;
  setBulkRejectReason: (reason: string) => void;
  pendingCount: number;
  onBulkApprove: () => void;
  onBulkReject: () => void;
  isLoading: boolean;

  // Partner transfer dialogs
  chuyenLoOpen: boolean;
  setChuyenLoOpen: (open: boolean) => void;
  nhapKQOpen: boolean;
  setNhapKQOpen: (open: boolean) => void;

  // Admin global flows
  globalApproveOpen: boolean;
  setGlobalApproveOpen: (open: boolean) => void;
  resetAllDialogOpen: boolean;
  setResetAllDialogOpen: (open: boolean) => void;
  rejectUnpaidDialogOpen: boolean;
  setRejectUnpaidDialogOpen: (open: boolean) => void;
  globalSummary?: TimesheetSummary;
  onConfirmGlobalApprove: () => void;
  onConfirmResetAll: () => void;
  approveAllPending: boolean;
  resetAllPending: boolean;
  selectedProjectNumber?: number;
}

export function TimesheetPageDialogs({
  bccUploadOpen,
  setBccUploadOpen,
  bccHistoryOpen,
  setBccHistoryOpen,
  selectedProjectId,
  projects,
  bulkApproveOpen,
  setBulkApproveOpen,
  bulkRejectOpen,
  setBulkRejectOpen,
  bulkRejectReason,
  setBulkRejectReason,
  pendingCount,
  onBulkApprove,
  onBulkReject,
  isLoading,
  chuyenLoOpen,
  setChuyenLoOpen,
  nhapKQOpen,
  setNhapKQOpen,
  globalApproveOpen,
  setGlobalApproveOpen,
  resetAllDialogOpen,
  setResetAllDialogOpen,
  rejectUnpaidDialogOpen,
  setRejectUnpaidDialogOpen,
  globalSummary,
  onConfirmGlobalApprove,
  onConfirmResetAll,
  approveAllPending,
  resetAllPending,
  selectedProjectNumber,
}: TimesheetPageDialogsProps) {
  return (
    <>
      <BCCUploadModal
        open={bccUploadOpen}
        onClose={() => setBccUploadOpen(false)}
        projectId={selectedProjectId}
        projects={projects}
      />

      <UploadHistorySheet
        open={bccHistoryOpen}
        onClose={() => setBccHistoryOpen(false)}
        projectId={selectedProjectNumber}
        projects={projects}
      />

      {/* Filter-scoped bulk confirm dialogs (quanly/ketoan) */}
      <ConfirmDialog
        open={bulkApproveOpen}
        onOpenChange={setBulkApproveOpen}
        title="Duyệt bảng công hàng loạt"
        description={`Duyệt tất cả ${pendingCount} bảng công đang chờ trong phạm vi bộ lọc hiện tại?`}
        confirmText="Duyệt"
        onConfirm={onBulkApprove}
        loading={isLoading}
      />

      <ChuyenLoDialog open={chuyenLoOpen} onOpenChange={setChuyenLoOpen} />
      <NhapKQDialog open={nhapKQOpen} onOpenChange={setNhapKQOpen} />

      <ConfirmDialog
        open={bulkRejectOpen}
        onOpenChange={setBulkRejectOpen}
        title="Loại bảng công hàng loạt"
        description={
          <div className="space-y-3">
            <p>
              Loại tất cả {pendingCount} bảng công đang chờ trong phạm vi bộ lọc hiện tại?
            </p>
            <Textarea
              value={bulkRejectReason}
              onChange={(e) => setBulkRejectReason(e.target.value)}
              placeholder="Lý do loại (bắt buộc)"
              rows={3}
              className="text-sm"
            />
          </div>
        }
        confirmText="Loại"
        confirmVariant="destructive"
        disabled={!bulkRejectReason.trim()}
        onConfirm={onBulkReject}
        loading={isLoading}
      />

      {/* Admin global dialogs */}
      <ConfirmDialog
        open={globalApproveOpen}
        onOpenChange={setGlobalApproveOpen}
        title="Duyệt hết bảng công"
        description={
          <div className="space-y-0 divide-y divide-border/60">
            <div className="flex items-center justify-between py-2 text-sm">
              <span className="text-muted-foreground">Bảng công chờ duyệt</span>
              <span className="font-semibold tabular-nums">{globalSummary?.pendingApproval ?? 0}</span>
            </div>
            <div className="flex items-center justify-between py-2 text-sm">
              <span className="text-muted-foreground">Số NV liên quan</span>
              <span className="font-semibold tabular-nums">{globalSummary?.pendingEmployees ?? '—'}</span>
            </div>
          </div>
        }
        confirmText="Duyệt"
        onConfirm={onConfirmGlobalApprove}
        loading={approveAllPending}
        disabled={(globalSummary?.pendingApproval ?? 0) === 0}
      />

      <ConfirmDialog
        open={resetAllDialogOpen}
        onOpenChange={setResetAllDialogOpen}
        title="Bỏ duyệt tất cả bảng công"
        description={
          <div className="space-y-0 divide-y divide-border/60">
            <div className="flex items-center justify-between py-2 text-sm">
              <span className="text-muted-foreground">Bảng công đã duyệt</span>
              <span className="font-semibold tabular-nums">{globalSummary?.approvedEntries ?? 0}</span>
            </div>
            <div className="flex items-center justify-between gap-4 py-2 text-sm">
              <span className="text-muted-foreground">Bảng công đã thanh toán</span>
              <span className="font-semibold tabular-nums">{globalSummary?.paidEntries ?? 0}</span>
            </div>
            <p className="py-2 text-xs text-muted-foreground">
              Toàn bộ bảng công đã duyệt (chưa thanh toán) sẽ trở về trạng thái chờ duyệt. Bảng công đã thanh toán không bị ảnh hưởng.
            </p>
          </div>
        }
        confirmText="Bỏ duyệt"
        confirmVariant="destructive"
        onConfirm={onConfirmResetAll}
        loading={resetAllPending}
        disabled={(globalSummary?.approvedEntries ?? 0) === 0}
      />

      <RejectUnpaidTimesheetsDialog
        open={rejectUnpaidDialogOpen}
        onOpenChange={setRejectUnpaidDialogOpen}
        initialProjectId={selectedProjectNumber}
      />
    </>
  );
}
