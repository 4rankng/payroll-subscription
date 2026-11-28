import { useState } from 'react';
import { employeeService } from '@/services/api/employee.service';
import { showErrorNotification, showSuccessNotification } from '@/utils/error-handler';
import type { EmployeeFilters } from '@/types/api/employee.types';

/**
 * Sentinel project id for the export modal's "Chưa phân công" selection
 * (PAYSUB-47). The modal's onExport contract stays a plain number[] so every
 * call site keeps passing arrays through untouched.
 */
export const UNASSIGNED_EXPORT_ID = 0;

export const useEmployeeExport = () => {
  const [isExporting, setIsExporting] = useState(false);

  const exportEmployees = async (projectIds: number[]) => {
    setIsExporting(true);

    try {
      const includeUnassigned = projectIds.includes(UNASSIGNED_EXPORT_ID);
      const realProjectIds = projectIds.filter((id) => id !== UNASSIGNED_EXPORT_ID);

      const filters: EmployeeFilters = {};
      if (realProjectIds.length > 0) filters.projectIds = realProjectIds.join(',');
      if (includeUnassigned) filters.include_unassigned = true;

      const response = await employeeService.exportEmployees(
        Object.keys(filters).length > 0 ? filters : undefined
      );
      if (response?.message) {
        showSuccessNotification(response.message);
      }
    } catch (error) {
      showErrorNotification(error);
    } finally {
      setIsExporting(false);
    }
  };

  return {
    exportEmployees,
    isExporting
  };
};
