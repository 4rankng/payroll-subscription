import { XClose } from "@untitledui/icons";
import { FilterPill } from "@/components/shared/FilterPill";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ExportEmployeesModal } from "@/components/modals/ExportEmployeesModal";

import type { Employee } from "@/types/api/employee.types";

/* PAYSUB-90: compose "Nhân viên của tôi" per project — chips of the
   projects already in view (× releases the whole team) plus a picker that
   claims another project's team instantly. */
interface ClaimedProjectsBarProps {
  claimedProjects: { id: number; name: string }[];
  claimableProjects: { id: number; name: string; code: string }[];
  releasePending: boolean;
  onRelease: (project: { id: number; name: string }) => void;
  onClaimProject: (id: number) => void;
}

export function ClaimedProjectsBar({
  claimedProjects,
  claimableProjects,
  releasePending,
  onRelease,
  onClaimProject,
}: ClaimedProjectsBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-1.5 motion-safe:animate-fade-in-up [animation-delay:180ms] [animation-fill-mode:both]">
      {claimedProjects.map((project) => (
        <span
          key={project.id}
          className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/70 bg-muted/40 py-0.5 pl-2.5 pr-1 text-xs font-medium text-foreground"
        >
          <span className="truncate">{project.name}</span>
          <button
            type="button"
            onClick={() => onRelease(project)}
            disabled={releasePending}
            className="inline-flex h-6 min-h-6 w-6 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand disabled:opacity-50"
            aria-label={`Gỡ dự án ${project.name} khỏi danh sách`}
          >
            <XClose className="h-3 w-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      {claimableProjects.length > 0 && (
        <FilterPill
          value=""
          onChange={(v) => {
            const id = parseInt(v);
            if (!Number.isNaN(id)) onClaimProject(id);
          }}
          placeholder="+ Thêm dự án"
          options={claimableProjects.map((p) => ({ value: p.id.toString(), label: p.name }))}
        />
      )}
    </div>
  );
}

interface EmployeesPageDialogsProps {
  exportModalOpen: boolean;
  setExportModalOpen: (open: boolean) => void;
  projects: { id: number; name: string; code: string }[];
  onExport: (projectIds: number[]) => void;
  isExporting: boolean;
  releaseProjectTarget: { id: number; name: string } | null;
  setReleaseProjectTarget: (target: { id: number; name: string } | null) => void;
  releasePending: boolean;
  onConfirmRelease: (target: { id: number; name: string }) => Promise<void>;
  removeTarget: Employee | null;
  setRemoveTarget: (target: Employee | null) => void;
  removePending: boolean;
  onConfirmRemove: (target: Employee) => Promise<void>;
}

export function EmployeesPageDialogs({
  exportModalOpen,
  setExportModalOpen,
  projects,
  onExport,
  isExporting,
  releaseProjectTarget,
  setReleaseProjectTarget,
  releasePending,
  onConfirmRelease,
  removeTarget,
  setRemoveTarget,
  removePending,
  onConfirmRemove,
}: EmployeesPageDialogsProps) {
  return (
    <>
      <ExportEmployeesModal
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        onExport={onExport}
        projects={projects}
        isExporting={isExporting}
      />

      <ConfirmDialog
        open={releaseProjectTarget !== null}
        onOpenChange={(open) => {
          if (!open) setReleaseProjectTarget(null);
        }}
        title="Gỡ dự án khỏi danh sách?"
        description={
          releaseProjectTarget
            ? `Toàn bộ nhân viên của dự án "${releaseProjectTarget.name}" sẽ rời khỏi "Nhân viên của tôi". Bạn có thể thêm lại từ "+ Thêm dự án" bất kỳ lúc nào.`
            : ""
        }
        confirmText="Gỡ dự án"
        cancelText="Giữ lại"
        confirmVariant="destructive"
        loading={releasePending}
        onConfirm={() => {
          if (!releaseProjectTarget) return Promise.resolve();
          return onConfirmRelease(releaseProjectTarget);
        }}
      />

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveTarget(null);
        }}
        title="Xóa khỏi danh sách của tôi?"
        description={
          removeTarget
            ? `Nhân viên ${removeTarget.fullname} sẽ rời khỏi "Nhân viên của tôi". Bạn có thể yêu cầu quản lý lại từ "Tất cả NV" bất kỳ lúc nào.`
            : ""
        }
        confirmText="Xóa khỏi danh sách"
        cancelText="Giữ lại"
        confirmVariant="destructive"
        loading={removePending}
        onConfirm={() => {
          if (!removeTarget) return Promise.resolve();
          return onConfirmRemove(removeTarget);
        }}
      />
    </>
  );
}
