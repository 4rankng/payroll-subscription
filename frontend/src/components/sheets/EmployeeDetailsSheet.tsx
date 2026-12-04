import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { EmployeeDetailsSheet as EmployeeDetailsSheetComponent } from "@/components/employees/details/EmployeeDetailsSheet";
import { useEmployee } from "@/hooks/api/useEmployees";
import { useSearchParams } from "react-router-dom";
import type { Employee } from "@/types/api/employee.types";
import type { Bank } from "@/types/api/bank.types";
import type { ModalConfig } from "@/types/modal-config.types";
import { QueryKeys } from '@/lib/queryKeys';

export const modalConfig: ModalConfig = {
  id: 'employee_details_sheet',
  name: 'Chi tiết nhân viên',
  description: 'Xem và chỉnh sửa thông tin chi tiết của nhân viên, bao gồm phân quyền truy cập.',
  category: 'employee',
  permissions: {
    action: 'read',
    subject: 'Employee',
    roles: ['admin', 'quanly', 'ketoan', 'giamdoc'],
  },
  deeplink: {
    enabled: true,
    params: ['id'],
    example: '?modal=employee_details_sheet&id=123',
    validateParams: (params) => {
      if (!params || Object.keys(params).length === 0) return true;
      return !!(params.id && !isNaN(Number(params.id)));
    }
  },
  requiresAuth: true,
  encryptData: false,
};

interface EmployeeDetailsSheetProps {
  employee?: Employee | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdate?: (employeeId: number, employeeData: Partial<Employee>, bankObject?: Bank | null) => void;
  onDelete?: (employee: Employee) => void;
}

/**
 * Simple container component for EmployeeDetailsSheet with local state management
 * Uses local state for tab switching - no URL synchronization
 */
export function EmployeeDetailsSheet({
  employee: propEmployee,
  isOpen,
  onClose,
  onUpdate,
  onDelete
}: EmployeeDetailsSheetProps) {
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const employeeId = searchParams.get('id');
  // DASH-06 banner row links append &focus=mobile to deep-link the phone field.
  const focus = searchParams.get('focus');

  const { data: fetchedEmployee, isError } = useEmployee(
    employeeId ? parseInt(employeeId) : 0,
    isOpen && !!employeeId && !propEmployee
  );

  const employee = propEmployee || fetchedEmployee;

  const handleClose = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: QueryKeys.employees.all });
    onClose();
  }, [queryClient, onClose]);

  const handleRefetch = useCallback(() => {
    if (employeeId && !propEmployee) {
      queryClient.invalidateQueries({ queryKey: QueryKeys.employees.employeeRoot(parseInt(employeeId)) });
    }
  }, [employeeId, propEmployee, queryClient]);

  return (
    <EmployeeDetailsSheetComponent
      employee={employee}
      fetchError={isError}
      isOpen={isOpen}
      onClose={handleClose}
      focusMobile={focus === 'mobile'}
      onUpdate={onUpdate}
      onDelete={onDelete}
      onRefetch={handleRefetch}
    />
  );
}

// Default export for backward compatibility
export default EmployeeDetailsSheet;
