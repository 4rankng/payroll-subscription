import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { SlideSheetTemplate } from "@/components/sheets/templates/SlideSheetTemplate";
import { RemoveEmployeeSheet } from "@/components/modals/RemoveEmployeeModal";
import { DeleteEmployeeModal } from "./components/DeleteEmployeeModal";
import { ResetPasswordModalContainer } from "@/components/modals/ResetPasswordModalContainer";
import { useEmployeeForm } from "@/hooks/employees/useEmployeeForm";
import { useEmployeeDetails } from "@/hooks/employees/useEmployeeDetails";
import { useUpdateEmployee, useDeleteEmployee, useRequestEmployeeAccess } from "@/hooks/api/useEmployees";
import { useIsMobile } from '@/hooks/useBreakpoint';
import { useCan } from "@/lib/rbac";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  Calendar,
  Mail,
  Phone,
  MapPin,
  Hash,
  Clock,
  User,
  AtSign,
  FileDown,
  Pencil,
  HandHeart,
} from "lucide-react";
import { authManager } from "@/lib/auth";
import { format } from "date-fns";
import { employeeService } from "@/services/api/employee.service";
import { showErrorNotification, showSuccessNotification } from "@/utils/error-handler";
import type { Employee } from "@/types/api/employee.types";
import type { EmployeeTimesheetResponse } from "@/types/api/timesheet.types";

// Components
import { EmployeeHeader } from "./components/EmployeeHeader";
import { EmployeeEditForm } from "./components/EmployeeEditForm";
import { EmployeeProjectSection } from "./components/EmployeeProjectSection";
import { EmployeeBankInfo } from "./components/EmployeeBankInfo";
import { EmployeeStatistics } from "./components/EmployeeStatistics";
import { EmployeeActions } from "./components/EmployeeActions";
import { EmployeeUserAccessTab } from "./EmployeeUserAccessTab";
import { QueryKeys } from '@/lib/queryKeys';

interface EmployeeDetailsSheetProps {
  employee?: Employee | null;
  // True when the detail fetch failed (e.g. partner 403 on GET /employees/:id).
  // Lets us show a real error state instead of hanging on the loading skeleton.
  fetchError?: boolean;
  isOpen: boolean;
  onClose: () => void;
  onUpdate?: (employeeId: number, employeeData: Partial<Employee>) => Promise<void> | void;
  onDelete?: (employee: Employee) => void;
  onRefetch?: () => void;
  /** DASH-06: focus + highlight the phone field (banner row links). */
  focusMobile?: boolean;
}

export function EmployeeDetailsSheet({
  employee: propEmployee,
  fetchError = false,
  isOpen,
  onClose,
  onUpdate,
  onDelete,
  onRefetch,
  focusMobile = false
}: EmployeeDetailsSheetProps) {
  // ALL HOOKS MUST BE CALLED AT THE TOP - Rules of Hooks
  const queryClient = useQueryClient();
  const updateEmployeeMutation = useUpdateEmployee();
  const deleteEmployeeMutation = useDeleteEmployee();
  const [projectToRemove, setProjectToRemove] = useState<number | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isResetPasswordModalOpen, setIsResetPasswordModalOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const isNarrowViewport = useIsMobile();

  // Use the employee prop from container (container handles data fetching)
  const employee = propEmployee;

  // Form management - MUST be called before any useCallback that uses its return values
  const {
    isEditing,
    setIsEditing,
    formData,
    handleInputChange,
    handleSave,
    handleCancel,
    resetFormData,
    projectChanges,
    handleProjectChange,
    applyProjectChanges,
    isDirty,
  } = useEmployeeForm({
    employee,
    onUpdate: onUpdate || (() => {})
  });

  // Data management - MUST be called before any useCallback that uses its return values
  const {
    timesheetData,
    timesheetLoading,
    summaryData,
    summaryLoading,
    projects,
    showRemoveModal,
    setShowRemoveModal,
    removeResponseMessage,
    setRemoveResponseMessage,
    handleRemoveFromProject,
    timesheetFilters,
    timesheetSorting,
    setTimesheetSorting,
    handlePageChange,
    handleDateRangeChange,
    removeEmployee,
  } = useEmployeeDetails({ employee, onRefetch: onRefetch || (() => {}) });

  // Default update handler
  const defaultOnUpdate = useCallback(async (employeeId: number, employeeData: Partial<Employee>) => {
    return new Promise<void>((resolve, reject) => {
      updateEmployeeMutation.mutate({
        id: employeeId,
        data: employeeData
      }, {
        onSuccess: () => {
          // Cache is already updated with backend response in useUpdateEmployee hook
          resolve();
        },
        onError: (error) => {
          reject(error);
        }
      });
    });
  }, [updateEmployeeMutation]);

  const defaultOnDelete = useCallback((employee: Employee) => {
    setIsDeleteModalOpen(true);
  }, []);

  // Handle employee deletion
  const handleDeleteEmployee = async () => {
    if (!employee) return;

    try {
      await deleteEmployeeMutation.mutateAsync(employee.id);
      setIsDeleteModalOpen(false);
      handleClose(); // Close the sheet after successful deletion
    } catch (error) {
      console.error('Failed to delete employee:', error);
    }
  };

  // Wrapped close handler with cache invalidation
  const handleClose = useCallback(() => {
    // Invalidate cache to ensure fresh data on next open
    queryClient.invalidateQueries({ queryKey: QueryKeys.employees.all });
    onClose();
  }, [queryClient, onClose]);

  // Check if current user can manage employee access (admin or employee creator)
  const isEmployeeCreator = employee?.created_by === authManager.getUserId();
  const userRole = authManager.getUserRole();
  const isAdmin = userRole === 'admin';
  const canManageEmployeeAccess = isAdmin || isEmployeeCreator;

  // Preview mode: partner viewing an employee they don't manage (global pool).
  // Backend withholds bank/contact fields and omits summaries for rows the
  // partner doesn't manage; hide all mutating actions and offer the one
  // action that makes sense: request management.
  const isPreviewOnly = !isAdmin && employee?.is_accessible === false;
  // KB "Vai trò & phân quyền" (phán quyết 29/11): trang Nhân viên không phải
  // read-only với Giám đốc — admin/quanly/giamdoc sửa thông tin và quản lý
  // phân công dự án; ketoan giữ nguyên chỉ xem (employees:view).
  const canManageEmployees = useCan('employees:manage');
  const requestAccess = useRequestEmployeeAccess();
  const handleClaimAccess = useCallback(() => {
    if (!employee) return;
    requestAccess.mutate(employee.id, {
      onSuccess: () => handleClose(),
    });
  }, [employee, requestAccess, handleClose]);

  const avatar = useMemo(() => ({
    custom: employee ? <EmployeeHeader employee={employee} showName={true} /> : null
  }), [employee]);

  // Custom handlers with direct form state management
  const handleEditClick = useCallback(() => {
    setIsEditing(true);
  }, [setIsEditing]);

  const handleSaveClick = useCallback(async () => {
    const saved = await handleSave();
    // Validation failure or API error keeps the editor open so the operator
    // can fix the fields instead of losing the typed values.
    if (!saved) return;
    // Cache is already updated with backend response in useUpdateEmployee hook
    setIsEditing(false);
  }, [handleSave, setIsEditing]);

  const handleCancelClick = useCallback(() => {
    handleCancel(); // This is from useEmployeeForm hook
  }, [handleCancel]);

  // Handle project removal
  const handleProjectRemove = useCallback((projectId: number) => {
    setProjectToRemove(projectId);
    setShowRemoveModal(true);
  }, [setShowRemoveModal]);

  // Handle confirm removal
  const handleConfirmRemoval = useCallback(async (employeeId: number, projectId: number, lastDate?: string) => {
    if (employee && projectToRemove) {
      await handleRemoveFromProject(employeeId, projectId, lastDate);
      setProjectToRemove(null);
    }
  }, [employee, projectToRemove, handleRemoveFromProject]);

  const handleExport = useCallback(async () => {
    if (!employee) return;
    setIsExporting(true);
    try {
      await employeeService.exportEmployeeDetail(employee.id, employee.fullname);
      showSuccessNotification("Xuất Excel thành công");
    } catch {
      showErrorNotification("Lỗi xuất Excel", "Không thể xuất hồ sơ nhân viên. Vui lòng thử lại.");
    } finally {
      setIsExporting(false);
    }
  }, [employee]);

  const headerActions = useMemo(() => {
    if (!employee || isEditing || isPreviewOnly) return undefined;
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={handleExport}
        disabled={isExporting}
        title="Xuất hồ sơ"
        aria-label={isExporting ? "Đang xuất hồ sơ nhân viên" : "Xuất Excel hồ sơ nhân viên"}
        className={isNarrowViewport ? "min-h-11 min-w-11 px-2.5 gap-1 text-xs" : "min-h-8 px-3 gap-1.5 text-sm"}
      >
        <FileDown className="h-3.5 w-3.5" />
        {!isNarrowViewport && "Xuất Excel"}
      </Button>
    );
  }, [employee, isEditing, isPreviewOnly, handleExport, isExporting, isNarrowViewport]);

  const footer = useMemo(() => {
    if (!employee || isEditing) return null;

    const currentProjects = employee.current_projects ?? [];
    const canDelete = employee.can_delete !== false && !currentProjects.some(
      (project) => project.payment_schedule === "flexible",
    );

    return (
      <EmployeeActions
        onDelete={isPreviewOnly ? undefined : (canDelete ? () => (onDelete || defaultOnDelete)(employee) : undefined)}
        onResetPassword={isPreviewOnly ? undefined : () => setIsResetPasswordModalOpen(true)}
        onClose={handleClose}
      />
    );
  }, [employee, isEditing, onDelete, defaultOnDelete, handleClose, isPreviewOnly]);

  const editingFooter = useMemo(() => {
    if (!employee || !isEditing) return null;

    return (
      <EmployeeActions
        onSave={handleSaveClick}
        onCancel={handleCancelClick}
        isDirty={isDirty}
        onDelete={() => (onDelete || defaultOnDelete)(employee)}
        onResetPassword={() => setIsResetPasswordModalOpen(true)}
        onClose={undefined}
      />
    );
  }, [employee, isEditing, handleSaveClick, handleCancelClick, isDirty, onDelete, defaultOnDelete]);

  // Early returns AFTER all hooks are called
  if (!isOpen) {
    return null;
  }

  if (!employee) {
    if (fetchError) {
      return (
        <SlideSheetTemplate
          isOpen={isOpen}
          onClose={onClose}
          title="Không tải được"
          size="default"
        >
          <div className="p-6 flex flex-col items-center justify-center text-center gap-3">
            <AlertCircle className="h-10 w-10 text-destructive" />
            <div className="space-y-1">
              <p className="font-medium">Không thể tải thông tin nhân viên</p>
              <p className="text-sm text-muted-foreground">
                Bạn không có quyền xem nhân viên này hoặc dữ liệu không tồn tại.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={onClose} className="min-h-11 sm:min-h-0 sm:h-8">
              Đóng
            </Button>
          </div>
        </SlideSheetTemplate>
      );
    }
    return (
      <SlideSheetTemplate
        isOpen={isOpen}
        onClose={onClose}
        title="Đang tải..."
        size="default"
      >
        <div className="p-4 space-y-4">
          <div className="text-center text-muted-foreground">
            <p>Đang tải thông tin nhân viên...</p>
            <p className="text-sm">ID: Loading...</p>
          </div>
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        </div>
      </SlideSheetTemplate>
    );
  }

  return (
    <>
      <SlideSheetTemplate
        isOpen={isOpen}
        onClose={handleClose}
        title=""
        avatar={avatar}
        footer={isEditing ? editingFooter : footer}
        headerActions={headerActions}
        className={[
          "employee-details-sheet p-0",
          // Drawer contract: fixed to the right viewport edge (SheetContent's
          // inset-y-0 right-0), width min(480px, 100vw). The old 60%/800px
          // sizing overflowed viewports narrower than 800px.
          isNarrowViewport ? "w-full" : "w-[min(480px,100vw)]",
          // Compact band contract: header/footer padding and heights live in
          // admin-console-toto.css (.employee-details-sheet scope); only the
          // close button is pinned here — 44px tap target on mobile, h-8 w-8
          // ghost rounded-md far top-right on desktop.
          "[&_.sheet-close-btn]:h-11 [&_.sheet-close-btn]:w-11",
          "min-[768px]:[&_.sheet-close-btn]:h-8 min-[768px]:[&_.sheet-close-btn]:w-8",
          "[&_.sheet-close-btn]:rounded-md",
        ].join(" ")}
      >
        <div className="space-y-3 py-1">
          {/* ── Personal info / Edit form ── */}
          {isEditing ? (
            <EmployeeEditForm
              employee={employee}
              formData={formData}
              onInputChange={handleInputChange}
              focusMobile={focusMobile}
            />
          ) : (
            <>
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Thông tin cá nhân</p>
                {!isPreviewOnly && canManageEmployees && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleEditClick}
                    className={isNarrowViewport ? "min-h-11 px-3 gap-1 text-xs" : "h-8 px-3 gap-1 text-xs"}
                  >
                    <Pencil className="h-3 w-3" />
                    Chỉnh sửa
                  </Button>
                )}
              </div>
              {isPreviewOnly && (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-info/30 bg-info/5 px-3 py-2.5">
                  <p className="text-xs text-foreground/80">
                    Bạn đang xem bản xem trước. Thông tin ngân hàng, địa chỉ và lịch sử được ẩn.
                  </p>
                  <Button
                    size="sm"
                    onClick={handleClaimAccess}
                    disabled={requestAccess.isPending}
                    className="shrink-0 gap-1.5"
                  >
                    <HandHeart className="h-3.5 w-3.5" />
                    Yêu cầu quản lý
                  </Button>
                </div>
              )}
              <EmployeePersonalInfo employee={employee} />

              {/* ── Bank info (view only) ── */}
              <div className="border-t border-border/65 pt-3 space-y-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Thông tin ngân hàng</p>
                <EmployeeBankInfo employee={employee} />
              </div>

              {/* ── Projects ── */}
              <div className="border-t border-border/65 pt-3">
                <EmployeeProjectSection
                  employee={employee}
                  onRemove={canManageEmployees && !isPreviewOnly ? handleProjectRemove : undefined}
                  isRemoving={removeEmployee.isPending}
                  isEditing={false}
                  projectChanges={projectChanges}
                  onProjectChange={handleProjectChange}
                  onProjectApply={applyProjectChanges}
                  allowProjectLinking={!isPreviewOnly && canManageEmployees}
                />
              </div>

              {/* ── Statistics (management data — hidden in preview) ── */}
              {!isPreviewOnly && (
                <div className="border-t border-border/65 pt-3">
                  <EmployeeStatistics
                    employee={employee}
                    summaryData={summaryData}
                    summaryLoading={summaryLoading}
                    timesheetData={timesheetData}
                    timesheetLoading={timesheetLoading}
                    timesheetFilters={timesheetFilters}
                    timesheetSorting={timesheetSorting}
                    onTimesheetSortingChange={setTimesheetSorting}
                    onPageChange={handlePageChange}
                    onDateRangeChange={handleDateRangeChange}
                  />
                </div>
              )}

              {/* ── Permissions ── */}
              {canManageEmployeeAccess && (
                <div className="border-t border-border/65 pt-3">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Phân quyền</p>
                  <EmployeeUserAccessTab employee={employee} />
                </div>
              )}
            </>
          )}
        </div>
      </SlideSheetTemplate>

      <RemoveEmployeeSheet
        employee={employee}
        projectId={projectToRemove}
        isOpen={showRemoveModal}
        onClose={() => {
          setShowRemoveModal(false);
          setProjectToRemove(null);
          setRemoveResponseMessage(undefined);
        }}
        onConfirm={handleConfirmRemoval}
        isLoading={removeEmployee.isPending}
        responseMessage={removeResponseMessage}
      />

      {/* Delete Employee Confirmation Modal */}
      <DeleteEmployeeModal
        employee={employee}
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={handleDeleteEmployee}
        isLoading={deleteEmployeeMutation.isPending}
      />

      {/* Reset Employee Password Modal */}
      <ResetPasswordModalContainer
        isOpen={isResetPasswordModalOpen}
        onClose={() => setIsResetPasswordModalOpen(false)}
        targetType="employee"
        employeeId={employee.id.toString()}
      />
    </>
  );
}

// Personal Information component for view mode
const EmployeePersonalInfo = React.memo(function EmployeePersonalInfo({ employee }: { employee: Employee }) {
  return (
    <div className="rounded-lg bg-muted/30 px-3 py-1">
        {/* Row 1: username + CCCD */}
        <div className="grid grid-cols-1 gap-x-4 border-b border-border/65 min-[420px]:grid-cols-2">
          <div className="flex flex-col gap-1 py-2 min-[360px]:flex-row min-[360px]:items-baseline min-[360px]:justify-between">
            <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1"><AtSign className="w-3 h-3" />Đăng nhập</span>
            <span className="text-xs font-mono font-medium break-all min-[360px]:text-right">{employee.username || <span className="font-sans text-muted-foreground/60">Chưa cập nhật</span>}</span>
          </div>
          <div className="flex flex-col gap-1 py-2 min-[360px]:flex-row min-[360px]:items-baseline min-[360px]:justify-between">
            <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1"><Hash className="w-3 h-3" />CCCD</span>
            <span className="text-xs font-mono font-medium break-all min-[360px]:text-right">{employee.cccd || <span className="font-sans text-muted-foreground/60">Chưa cập nhật</span>}</span>
          </div>
        </div>
        {/* Row 2: phone + DOB */}
        <div className="grid grid-cols-1 gap-x-4 border-b border-border/65 min-[420px]:grid-cols-2">
          <div className="flex flex-col gap-1 py-2 min-[360px]:flex-row min-[360px]:items-baseline min-[360px]:justify-between">
            <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1"><Phone className="w-3 h-3" />Điện thoại</span>
            <span className="text-xs font-medium break-all min-[360px]:text-right">{employee.mobile || <span className="text-muted-foreground/60">Chưa cập nhật</span>}</span>
          </div>
          <div className="flex flex-col gap-1 py-2 min-[360px]:flex-row min-[360px]:items-baseline min-[360px]:justify-between">
            <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1"><Calendar className="w-3 h-3" />Ngày sinh</span>
            <span className="text-xs font-medium min-[360px]:text-right">
              {employee.date_of_birth ? format(new Date(employee.date_of_birth), 'dd/MM/yyyy') : <span className="text-muted-foreground/60">Chưa cập nhật</span>}
            </span>
          </div>
        </div>
        {/* Row 3: email + address */}
        <div className="flex flex-col gap-1 border-b border-border/65 py-2 min-[360px]:flex-row min-[360px]:items-baseline min-[360px]:justify-between">
          <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1"><Mail className="w-3 h-3" />Email</span>
          <span className="text-xs font-medium break-all min-[360px]:text-right">{employee.email || <span className="text-muted-foreground/60">Chưa cập nhật</span>}</span>
        </div>
        <div className="flex flex-col gap-1 border-b border-border/65 py-2 min-[360px]:flex-row min-[360px]:items-baseline min-[360px]:justify-between">
          <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1"><MapPin className="w-3 h-3" />Địa chỉ</span>
          <span className="text-xs font-medium leading-relaxed break-words min-[360px]:text-right">{employee.address || <span className="text-muted-foreground/60">Chưa cập nhật</span>}</span>
        </div>
        {/* Row 4: join date */}
        <div className="flex flex-col gap-1 py-2 min-[360px]:flex-row min-[360px]:items-baseline min-[360px]:justify-between">
          <span className="text-xs text-muted-foreground shrink-0 flex items-center gap-1"><Clock className="w-3 h-3" />Tham gia</span>
          <span className="text-xs font-medium min-[360px]:text-right">
            {employee.created_at ? format(new Date(employee.created_at), 'dd/MM/yyyy') : <span className="text-muted-foreground/60">Chưa cập nhật</span>}
          </span>
        </div>
      </div>
  );
});
