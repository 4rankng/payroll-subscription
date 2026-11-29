export const formatProjectCurrency = (amount: number): string => {
  return new Intl.NumberFormat('vi-VN').format(amount) + ' ₫';
};

export const formatBudgetDisplay = (amount: number): string => {
  return formatProjectCurrency(amount);
};

/**
 * Get color class for employee count display
 * Returns different colors based on team size
 */
export const getEmployeeCountColor = (count: number): string => {
  if (count === 0) {
    return "text-muted-foreground";
  }
  if (count <= 10) {
    return "text-blue-700 dark:text-blue-400";
  }
  if (count <= 20) {
    return "text-green-700 dark:text-green-400";
  }
  return "text-teal-700 dark:text-teal-400";
};

/**
 * Format employee count for display
 * Returns '-' for zero, otherwise returns the count
 */
export const formatEmployeeCount = (count: number | undefined | null): string => {
  if (!count || count === 0) {
    return "-";
  }
  return count.toString();
};

/**
 * Format a project's salary period for display in the projects table.
 * Defaults to the full current month when both period markers are zero.
 */
export const formatSalaryPeriodLabel = (
  salaryPeriodFrom?: number | null,
  salaryPeriodTo?: number | null,
): string => {
  const now = new Date();
  const currentMonthIndex = now.getMonth();
  const currentYear = now.getFullYear();
  const lastDayOfCurrentMonth = new Date(currentYear, currentMonthIndex + 1, 0).getDate();

  const fromValue = salaryPeriodFrom ?? 0;
  const toValue = salaryPeriodTo ?? 0;

  const formatDayMonth = (day: number, month: number) => `${day.toString().padStart(2, "0")}/${month
    .toString()
    .padStart(2, "0")}`;

  if (fromValue === 0 && toValue === 0) {
    const currentMonthNumber = currentMonthIndex + 1;
    return `${formatDayMonth(1, currentMonthNumber)} - ${formatDayMonth(
      lastDayOfCurrentMonth,
      currentMonthNumber,
    )}`;
  }

  const startDay = fromValue > 0 ? fromValue : 1;
  const endDay = toValue > 0 ? toValue : lastDayOfCurrentMonth;
  const previousMonthNumber = ((currentMonthIndex + 11) % 12) + 1;
  const currentMonthNumber = currentMonthIndex + 1;

  return `${formatDayMonth(startDay, previousMonthNumber)} - ${formatDayMonth(endDay, currentMonthNumber)}`;
};
