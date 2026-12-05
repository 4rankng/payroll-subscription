import { useCallback, useMemo, useState } from 'react';
import { format, startOfMonth } from 'date-fns';
import { useTopPaidEmployees } from '@/hooks/api/useDashboard';
import { useEmployeeModals } from '@/hooks/useModalNavigation';

const ALL_VALUE = 'all';

export interface UsePartnerDashboardOptions {
  /** Renders the period label from the selected month; `isAll` is true when "all time" is selected. */
  formatPeriodLabel: (selectedMonth: string, isAll: boolean) => string;
}

/**
 * Shared partner dashboard core (desktop + mobile shells). Owns the selected
 * month state with the ALL_VALUE → undefined API mapping, the top-paid
 * employees query, the period/max leaderboard derivations and the
 * URL-driven employee-details callbacks. Shells only lay this out.
 */
export function usePartnerDashboard({ formatPeriodLabel }: UsePartnerDashboardOptions) {
  const [selectedMonth, setSelectedMonth] = useState<string>(
    format(startOfMonth(new Date()), 'yyyy-MM'),
  );
  const handleMonthChange = useCallback((value: string) => setSelectedMonth(value), []);

  const apiMonth = selectedMonth === ALL_VALUE ? undefined : selectedMonth;
  const { data: topPaid, isLoading: isTopLoading } = useTopPaidEmployees(
    apiMonth ? { month: apiMonth } : undefined,
  );

  const periodLabel = useMemo(
    () => formatPeriodLabel(selectedMonth, selectedMonth === ALL_VALUE),
    [formatPeriodLabel, selectedMonth],
  );

  const topEmployees = useMemo(() => topPaid?.employees ?? [], [topPaid?.employees]);
  const maxPaid = topEmployees[0]?.total_paid_vnd ?? 0;

  // Employee rows open the employee details sheet through the URL-driven
  // modal system — same wiring as the partner EmployeesPage.
  const { openEmployeeDetails } = useEmployeeModals();
  const handleEmployeeClick = useCallback(
    (employee: { id: number }) => openEmployeeDetails(employee.id.toString()),
    [openEmployeeDetails],
  );
  const handleEmployeeIdClick = useCallback(
    (employeeId: string) => openEmployeeDetails(employeeId),
    [openEmployeeDetails],
  );
  // DASH-06: banner rows deep-link the phone field (?focus=mobile) — the
  // banner context IS the fix context.
  const handleEmployeeFixClick = useCallback(
    (employee: { id: number }) => openEmployeeDetails(employee.id.toString(), undefined, 'mobile'),
    [openEmployeeDetails],
  );

  return {
    selectedMonth,
    handleMonthChange,
    apiMonth,
    topEmployees,
    isTopLoading,
    periodLabel,
    maxPaid,
    handleEmployeeClick,
    handleEmployeeIdClick,
    handleEmployeeFixClick,
  };
}
