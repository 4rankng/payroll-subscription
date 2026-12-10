import { useState, useEffect, useMemo } from "react";
import { useUpdateEmployeeProjectAssignment } from "@/hooks/api/useProjectEmployees";
import { validateFullname, validateMobileNotCCCD } from "@/lib/validation";
import { toast } from "@/components/ui/sonner";
import type { Employee } from "@/types/api/employee.types";
import type { EmployeeFormData } from "@/components/employees/details/types";

interface UseEmployeeFormProps {
  employee: Employee | null;
  onUpdate: (employeeId: number, employeeData: Partial<Employee>) => Promise<void> | void;
}

type AssignmentChange = {
  position?: string;
  start_date?: string;
  end_date?: string;
  payment_schedule?: 'weekly' | 'monthly' | 'flexible';
  assignmentId?: number;
};

// Maps an assignment draft onto the PUT /employees/:id/projects payload.
// An end_date of "" clears the end date (open-ended assignment). JSON null is
// never sent: the backend binds end_date to *string, so null arrives as nil
// and the handler skips the field — a silent no-op with a success toast.
const buildProjectUpdateData = (
  changes: AssignmentChange,
  projectId: number
): {
  project_id: number;
  assignment_id?: number;
  position?: string;
  start_date?: string;
  end_date?: string;
  payment_schedule?: 'weekly' | 'monthly' | 'flexible';
} => {
  const data: {
    project_id: number;
    assignment_id?: number;
    position?: string;
    start_date?: string;
    end_date?: string;
    payment_schedule?: 'weekly' | 'monthly' | 'flexible';
  } = { project_id: projectId };

  if (changes.assignmentId) {
    data.assignment_id = changes.assignmentId;
  }
  if (changes.position !== undefined) {
    data.position = changes.position;
  }
  if (changes.start_date !== undefined) {
    data.start_date = changes.start_date;
  }
  if (changes.end_date !== undefined) {
    data.end_date = changes.end_date;
  }
  if (changes.payment_schedule !== undefined) {
    data.payment_schedule = changes.payment_schedule;
  }
  return data;
};

export const useEmployeeForm = ({ employee, onUpdate }: UseEmployeeFormProps) => {
  const [isEditing, setIsEditing] = useState(false);
  const [projectChanges, setProjectChanges] = useState<Record<number, AssignmentChange>>({});
  const updateEmployeeProjectMutation = useUpdateEmployeeProjectAssignment();

  const [formData, setFormData] = useState<EmployeeFormData>({
    fullname: "",
    email: "",
    cccd: "",
    address: "",
    mobile: "",
    date_of_birth: "",
    bank_id: "",
    bank_account_number: "",
    bank_account_name: "",
  });

  useEffect(() => {
    if (employee && !isEditing) {
      setFormData({
        fullname: employee.fullname || "",
        email: employee.email || "",
        cccd: employee.cccd || "",
        address: employee.address || "",
        mobile: employee.mobile || "",
        date_of_birth: employee.date_of_birth || "",
        bank_id: employee.bank?.id ?? "",
        bank_account_number: employee.bank_account_number || "",
        bank_account_name: employee.bank_account_name || "",
      });
      setProjectChanges({});
    }
  }, [employee, isEditing]);

  const handleInputChange = (field: keyof Employee | "bank_id", value: string) => {
    if (field === "bank_id") {
      setFormData(prev => ({ ...prev, bank_id: value === "" ? "" : Number(value) }));
      return;
    }
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const handleProjectChange = (projectId: number, changes: AssignmentChange | null) => {
    if (changes === null) {
      setProjectChanges(prev => {
        const { [projectId]: _removed, ...rest } = prev;
        return rest;
      });
      return;
    }

    setProjectChanges(prev => {
      const existing = prev[projectId] ?? {};
      const next: AssignmentChange = {
        ...existing,
        ...changes,
      };

      if (changes.assignmentId !== undefined) {
        next.assignmentId = changes.assignmentId;
      }

      (Object.keys(next) as (keyof AssignmentChange)[]).forEach((key) => {
        if (next[key] === undefined) {
          delete next[key];
        }
      });

      // Remove assignmentId if it's the only remaining field
      if (Object.keys(next).length === 1 && next.assignmentId) {
        delete next.assignmentId;
      }

      if (Object.keys(next).length === 0) {
        const { [projectId]: _removed, ...rest } = prev;
        return rest;
      }

      return {
        ...prev,
        [projectId]: next,
      };
    });
  };

  const applyProjectChanges = async (projectId: number, changes: AssignmentChange) => {
    if (!employee) {
      return;
    }

    const { position, start_date, end_date, payment_schedule, assignmentId } = changes;
    const hasAssignmentUpdates = position !== undefined || start_date !== undefined || end_date !== undefined || payment_schedule !== undefined;

    if (!hasAssignmentUpdates) {
      return;
    }

    const resolveAssignmentId = () => {
      if (assignmentId) {
        return assignmentId;
      }
      return employee.current_projects?.find(
        (project) => project.project_id === projectId
      )?.project_employee_id;
    };

    const projectUpdateData = buildProjectUpdateData(changes, projectId);
    const resolvedAssignmentId = resolveAssignmentId();
    if (!projectUpdateData.assignment_id && resolvedAssignmentId) {
      projectUpdateData.assignment_id = resolvedAssignmentId;
    }

    await updateEmployeeProjectMutation.mutateAsync({
      employeeId: employee.id,
      data: projectUpdateData
    });

    setProjectChanges((prev) => {
      const { [projectId]: _removed, ...rest } = prev;
      return rest;
    });
  };

  // Returns false when validation failed or the API call errored, so the
  // caller can keep the editor open instead of discarding the operator's input.
  const handleSave = async (): Promise<boolean> => {
    if (employee) {
      try {
        // Validate fullname only when the operator actually edits it: legacy
        // records may already contain digits and must stay editable through
        // their other fields.
        if (formData.fullname && formData.fullname !== (employee.fullname || "")) {
          const fullnameValidation = validateFullname(formData.fullname);
          if (!fullnameValidation.valid) {
            toast({
              title: "Lỗi xác thực",
              description: fullnameValidation.error || "Họ tên không hợp lệ",
              variant: "destructive"
            });
            return false;
          }
        }

        // A CCCD typed into the phone field is rejected by the backend too; check
        // here so the operator gets the message before the request round-trip.
        if (formData.mobile) {
          const mobileGuard = validateMobileNotCCCD(formData.mobile);
          if (!mobileGuard.valid) {
            toast({
              title: "Lỗi xác thực",
              description: mobileGuard.error || "Số điện thoại không hợp lệ",
              variant: "destructive"
            });
            return false;
          }
        }

        // Bank capture is complete-or-none (same rule the backend enforces):
        // any bank field filled requires all three.
        const bankId = typeof formData.bank_id === "number" ? formData.bank_id : undefined;
        const bankAccount = formData.bank_account_number?.trim() || "";
        const bankHolder = formData.bank_account_name?.trim() || "";
        const hasAnyBankField = bankId !== undefined || bankAccount !== "" || bankHolder !== "";
        if (hasAnyBankField && (bankId === undefined || bankAccount === "" || bankHolder === "")) {
          toast({
            title: "Lỗi xác thực",
            description: "Nhập đủ cả ba trường ngân hàng: ngân hàng, số TK và chủ TK",
            variant: "destructive"
          });
          return false;
        }

        // Save employee data
        // Filter out empty or undefined fields to avoid backend validation errors
        const updateData: Record<string, unknown> = {};

        Object.entries(formData).forEach(([key, value]) => {
          if (value !== "" && value !== null && value !== undefined) {
            updateData[key] = value;
          }
        });
        if (hasAnyBankField) {
          updateData.bank_id = bankId;
          updateData.bank_account_number = bankAccount;
          updateData.bank_account_name = bankHolder;
        }

        await onUpdate(employee.id, updateData);

        // Save project changes
        for (const [projectIdStr, changes] of Object.entries(projectChanges)) {
          const projectId = parseInt(projectIdStr);
          const { position, start_date, payment_schedule } = changes;
          const hasAssignmentUpdates = position !== undefined || start_date !== undefined || payment_schedule !== undefined;

          // Only call API if there are actual changes
          if (hasAssignmentUpdates) {
            const projectUpdateData = buildProjectUpdateData(changes, projectId);

            await updateEmployeeProjectMutation.mutateAsync({
              employeeId: employee.id,
              data: projectUpdateData
            });
          }
        }

        // Clear project changes and exit edit mode
        setProjectChanges({});
        setIsEditing(false);
        return true;
      } catch (error) {
        // Error handling is already done in the API hooks
        console.error('Failed to save employee or project changes:', error);
        return false;
      }
    }
    return false;
  };

  const resetFormData = () => {
    if (employee) {
      setFormData({
        fullname: employee.fullname || "",
        email: employee.email || "",
        cccd: employee.cccd || "",
        address: employee.address || "",
        mobile: employee.mobile || "",
        date_of_birth: employee.date_of_birth || "",
        bank_id: employee.bank?.id ?? "",
        bank_account_number: employee.bank_account_number || "",
        bank_account_name: employee.bank_account_name || "",
      });
      setProjectChanges({});
    }
  };

  const handleCancel = () => {
    resetFormData();
    setIsEditing(false);
  };

  const isDirty = useMemo(() => {
    if (!employee) return false;

    const personalFields = [
      'fullname', 'email', 'cccd', 'address', 'mobile', 'date_of_birth',
    ] as const;

    const personalDirty = personalFields.some(
      f => (formData[f] ?? '') !== (employee[f] ?? ''),
    );
    // Responses carry the joined `bank` object, not the flat bank_id.
    const bankDirty =
      (formData.bank_id ?? '') !== (employee.bank?.id ?? '') ||
      (formData.bank_account_number ?? '') !== (employee.bank_account_number ?? '') ||
      (formData.bank_account_name ?? '') !== (employee.bank_account_name ?? '');

    if (personalDirty || bankDirty) return true;

    if (Object.keys(projectChanges).length > 0) return true;

    return false;
  }, [employee, formData, projectChanges]);

  return {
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
  };
};
