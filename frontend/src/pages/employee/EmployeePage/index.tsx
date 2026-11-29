import { useState, useMemo } from "react";
import { format } from "date-fns";
import { vi } from "date-fns/locale";
import { Skeleton } from "@/components/ui/skeleton";
import { useLogout } from "@/hooks/api/useAuth";
import {
  useEmployeeProfile,
  useUpdateEmployeePassword,
  useEmployeeTimesheetsInfinite,
} from "@/hooks/api/useEmployeePortal";
import { useSettingByKey } from "@/hooks/api/useSettings";
import { useEmployeeMonth } from "@/hooks/useEmployeeMonth";
import type { EmployeeTimesheetFilters } from "@/types/api/auth.types";
import { NotificationSheet } from "@/components/notifications/NotificationSheet";
import { EmployeeBankInfoCard } from "@/components/employees/EmployeeBankInfoCard";
import { EmployeeMobileShell } from "@/components/employees/EmployeeMobileShell";
import { EmployeeCanopy } from "@/components/employees/EmployeeCanopy";
import { EmployeeTimesheetPanel } from "@/components/employees/EmployeeTimesheetPanel";
import { ChangePasswordSheet } from "@/components/employees/ChangePasswordSheet";
import { useUnreadNotifications } from "@/hooks/api/useNotifications";
import { groupTimesheetsByDay } from "@/utils/employeePortal/timesheetGrouping";
import { useInfiniteScroll } from "@/hooks/use-infinite-scroll";
import {
  createRegularEmployeeHomeModel,
  hasEmployeeBankInfo,
} from "@/utils/employeePortal/mobileHome";

const EmployeePage = () => {
  const { mutate: logout } = useLogout();

  const month = useEmployeeMonth();
  const [passwordSheetOpen, setPasswordSheetOpen] = useState(false);
  const [notificationSheetOpen, setNotificationSheetOpen] = useState(false);

  const { data: profile, isLoading: profileLoading } = useEmployeeProfile();
  const {
    data: bulkTransferSetting,
    isLoading: paymentSettingLoading,
    isFetching: paymentSettingFetching,
    refetch: refetchPaymentSetting,
  } = useSettingByKey("bulk_transfer_payment_percentage", !!profile);
  const { data: unreadNotifications } = useUnreadNotifications();
  const bulkTransferPercentage = bulkTransferSetting?.value ? parseFloat(bulkTransferSetting.value) : 0;

  const baseFilters = useMemo<Omit<EmployeeTimesheetFilters, "page" | "pageSize">>(
    () => ({
      sortBy: "date",
      sortOrder: "desc",
      fromDate: month.fromDate,
      toDate: month.toDate,
    }),
    [month.fromDate, month.toDate]
  );

  const { data: infiniteData, isLoading: timesheetsLoading, isError: timesheetsError, isFetching: timesheetsFetching, refetch: refetchTimesheets, fetchNextPage, hasNextPage, isFetchingNextPage } =
    useEmployeeTimesheetsInfinite(baseFilters, 50);

  const {
    groupedDays,
    monthlyTotalHours,
    monthlyTotalSalary,
    totalPaid,
    totalPayable,
    totalRecords,
  } = useMemo(() => {
    const timesheets = infiniteData?.pages.flatMap((page) => page.data) ?? [];
    // Rejected entries stay visible as records but count as no pay: their
    // money is excluded from every payable total (ca bị loại không tính vào
    // tổng lương trong kỳ).
    const totals = timesheets.reduce(
      (summary, timesheet) => {
        const rejected = timesheet.timesheet_status === "rejected";
        return {
          monthlyTotalSalary: summary.monthlyTotalSalary + (rejected ? 0 : timesheet.amount),
          monthlyTotalHours: summary.monthlyTotalHours + timesheet.hours_worked,
          totalPaid: summary.totalPaid + (rejected ? 0 : timesheet.paid_amount),
          totalPayable: summary.totalPayable + (rejected ? 0 : timesheet.amount * bulkTransferPercentage),
        };
      },
      {
        monthlyTotalSalary: 0,
        monthlyTotalHours: 0,
        totalPaid: 0,
        totalPayable: 0,
      }
    );

    return {
      groupedDays: groupTimesheetsByDay(timesheets),
      totalRecords: infiniteData?.pages?.[0]?.pagination?.totalRecords ?? 0,
      ...totals,
    };
  }, [bulkTransferPercentage, infiniteData]);
  const { observerRef } = useInfiniteScroll({
    hasMore: !!hasNextPage && !timesheetsError,
    isLoading: isFetchingNextPage || timesheetsLoading,
    onLoadMore: () => { fetchNextPage(); },
  });

  const selectedMonthLabel = useMemo(
    () => format(month.date, "MMMM yyyy", { locale: vi }),
    [month.date]
  );
  const homeModel = useMemo(
    () =>
      createRegularEmployeeHomeModel({
        monthLabel: selectedMonthLabel,
        monthlyTotalSalary,
        monthlyTotalHours,
        totalPayable,
        totalPaid,
        workDayCount: groupedDays.length,
        totalRecords,
        hasBankInfo: hasEmployeeBankInfo(profile),
        unreadCount: unreadNotifications?.count,
      }),
    [
      groupedDays.length,
      monthlyTotalHours,
      monthlyTotalSalary,
      profile,
      selectedMonthLabel,
      totalPaid,
      totalPayable,
      totalRecords,
      unreadNotifications?.count,
    ]
  );

  const updatePasswordMutation = useUpdateEmployeePassword();

  const handleLogout = () => {
    logout();
  };

  const handleChangePassword = async (data: { currentPassword: string; newPassword: string }) => {
    await updatePasswordMutation.mutateAsync({
      current_password: data.currentPassword,
      new_password: data.newPassword,
    });
    setPasswordSheetOpen(false);
  };

  // A missing/404 bulk_transfer_payment_percentage is a configuration gap, not
  // a timesheet fetch failure — it must not blank the timesheet panel.
  // The wallet already defaults the percentage to 0 when unset.
  const payrollError = timesheetsError;
  const isInitialLoading = profileLoading || paymentSettingLoading || timesheetsLoading;
  const handleRetryPayroll = () => {
    if (timesheetsFetching || paymentSettingFetching) return;
    void Promise.all([refetchTimesheets(), refetchPaymentSetting()]);
  };

  if (isInitialLoading) {
    return (
      <EmployeeMobileShell chrome="skeleton" contentClassName="max-w-lg space-y-4">
        <div className="grid grid-cols-2 gap-3">
          {[1, 2, 3, 4].map((index) => <Skeleton key={index} className="h-20 w-full rounded-xl" />)}
        </div>
        <Skeleton className="h-12 w-full rounded-xl" />
        {[1, 2, 3].map((index) => <Skeleton key={index} className="h-32 w-full rounded-xl" />)}
      </EmployeeMobileShell>
    );
  }

  return (
    <EmployeeMobileShell
      employeeName={profile?.fullname}
      unreadCount={unreadNotifications?.count}
      onNotificationClick={() => setNotificationSheetOpen(true)}
      onChangePassword={() => setPasswordSheetOpen(true)}
      onLogout={handleLogout}
      canopy={
        <EmployeeCanopy
          employeeName={profile?.fullname}
          unreadCount={unreadNotifications?.count}
          onNotificationClick={() => setNotificationSheetOpen(true)}
          onChangePassword={() => setPasswordSheetOpen(true)}
          onLogout={handleLogout}
          wallet={payrollError ? undefined : { model: homeModel, paidAmount: totalPaid, totalAmount: monthlyTotalSalary }}
        />
      }
    >
      <div className="space-y-5">
        <EmployeeTimesheetPanel
          month={month}
          days={groupedDays}
          bulkTransferPercentage={bulkTransferPercentage}
          isLoading={timesheetsLoading}
          isError={payrollError}
          isRetrying={timesheetsFetching || paymentSettingFetching}
          onRetry={handleRetryPayroll}
          isFetchingNextPage={isFetchingNextPage}
          observerRef={observerRef}
        />

        <section id="employee-bank" className="scroll-mt-4">
          <EmployeeBankInfoCard profile={profile!} />
        </section>
      </div>

      <ChangePasswordSheet
        open={passwordSheetOpen}
        onOpenChange={setPasswordSheetOpen}
        onSubmit={handleChangePassword}
        isPending={updatePasswordMutation.isPending}
      />

      <NotificationSheet isOpen={notificationSheetOpen} onClose={() => setNotificationSheetOpen(false)} />
    </EmployeeMobileShell>
  );
};

export default EmployeePage;
