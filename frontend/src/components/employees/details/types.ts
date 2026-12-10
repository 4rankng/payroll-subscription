import type { Employee } from "@/types/api/employee.types";

export interface EmployeeDetailsProps {
  employee: Employee;
}

/** Edit-form draft: employee fields plus the flat bank_id the API writes
 *  (responses carry the joined `bank` object instead). */
export type EmployeeFormData = Partial<Employee> & { bank_id?: number | "" };

export interface EmployeeFormProps {
  employee: Employee;
  formData: EmployeeFormData;
  onInputChange: (field: keyof Employee | "bank_id", value: string) => void;
  /** DASH-06: autofocus + highlight the phone field when ?focus=mobile. */
  focusMobile?: boolean;
}

export interface EmployeeActionsProps {
  onEdit?: () => void;
  onSave?: () => void;
  onCancel?: () => void;
  onDelete?: () => void;
  onResetPassword?: () => void;
  onClose?: () => void;
  isDirty?: boolean;
}
