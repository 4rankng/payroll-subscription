// PAYSUB-131: the mobile top bar — ONE sticky 48px row merging the page
// title, the compact T11/2026 month pill, the notification bell and the
// avatar. Replaces the tall title header plus the separate month row and the
// account-tab bell/avatar so KPIs sit above the fold.
import { useState, type ComponentType, type SVGProps } from 'react';
import { ArrowLeft } from '@untitledui/icons';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NotificationBadge, NotificationSheet } from '@/components/notifications';
import { TimesheetMonthSelector } from '@/components/timesheet/TimesheetMonthSelector';
import { ThemeToggle } from '@/components/shared/ThemeToggle';
import { UserAvatarDropdown } from '@/components/shared/UserAvatarDropdown';
import { useUnreadNotifications } from '@/hooks/api/useNotifications';
import { cn } from '@/lib/utils';

interface MobileMonthControl {
  value: string;
  onChange: (value: string) => void;
  allowAll?: boolean;
}

interface MobilePageHeaderProps {
  /** Page title — 13px semibold, wraps to two lines inside the bar when the row is crowded. */
  title: string;
  /** Optional one-line note under the title (date, record count, …). */
  subtitle?: React.ReactNode;
  /** Mono domain kicker before the title (console contract). */
  kicker?: string;
  /** Optional icon rendered before the title block. */
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
  /** When provided, renders a back chevron on the left (drill-down pages). */
  back?: () => void;
  /** Extra controls rendered before the bell. */
  actions?: React.ReactNode;
  /** Month context for this page — renders the compact T11/2026 pill. */
  month?: MobileMonthControl;
  className?: string;
}

export const MobilePageHeader = ({
  title,
  subtitle,
  kicker,
  icon: Icon,
  back,
  actions,
  month,
  className,
}: MobilePageHeaderProps) => {
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const { data: unreadData } = useUnreadNotifications();
  const unreadCount = unreadData?.count || 0;

  // Admin routes carry the theme toggle in the bar; partner/employee mobile
  // headers (no [data-admin-ui] wrapper) render without it.
  const showThemeToggle =
    typeof document !== 'undefined' && !!document.querySelector('[data-admin-ui]');

  return (
    <>
      <header
        className={cn(
          'sticky top-0 z-30 border-b border-border bg-white pt-[env(safe-area-inset-top,0px)] dark:bg-card',
          className,
        )}
      >
        <div className="flex h-12 items-center gap-2 px-3">
          {back && (
            <Button
              variant="ghost"
              size="icon"
              className="-ml-1 h-8 w-8 shrink-0 rounded-lg text-foreground"
              onClick={back}
              aria-label="Quay lại"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
          <div className="flex min-w-0 flex-1 flex-col justify-center">
            <div className="flex min-w-0 items-baseline gap-1.5">
              {Icon && (
                <Icon
                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                  strokeWidth={2}
                />
              )}
              {kicker && (
                <span className="shrink-0 text-[10px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
                  {kicker}
                </span>
              )}
              <h1 className="min-w-0 break-words text-[13px] font-semibold leading-tight text-foreground">
                {title}
              </h1>
            </div>
            {subtitle && (
              <p className="truncate text-[11px] leading-tight text-muted-foreground">{subtitle}</p>
            )}
          </div>

          {month && (
            <TimesheetMonthSelector
              variant="pill"
              value={month.value}
              onChange={month.onChange}
              allowAll={month.allowAll ?? true}
              className="shrink-0"
            />
          )}
          {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}

          <Button
            variant="ghost"
            size="icon"
            onClick={() => setIsNotificationOpen(true)}
            className="relative h-8 w-8 shrink-0 rounded-lg text-foreground"
            aria-label={
              unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : 'Thông báo'
            }
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            <NotificationBadge count={unreadCount} className="-right-1 -top-1" />
          </Button>

          <UserAvatarDropdown className="h-8 w-8 shrink-0 [&>button]:h-8 [&>button]:w-8 [&>button]:p-0" />

          {showThemeToggle && (
            <div className="flex shrink-0 items-center [&_button]:h-8 [&_button]:w-8 [&_button]:min-h-0 [&_button]:rounded-lg [&_button]:p-0">
              <ThemeToggle />
            </div>
          )}
        </div>
      </header>

      <NotificationSheet
        variant="corporate"
        isOpen={isNotificationOpen}
        onClose={() => setIsNotificationOpen(false)}
      />
    </>
  );
};
