import { Bell, BellOff, Loader2, Smartphone } from 'lucide-react';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

interface PushNotificationToggleProps {
  className?: string;
}

/**
 * Toggle component for web push notifications.
 * Shows current permission state and allows subscribe/unsubscribe.
 */
export const PushNotificationToggle = ({ className }: PushNotificationToggleProps) => {
  const {
    permissionStatus,
    isSubscribed,
    isSupported,
    requestPermission,
    unsubscribe,
    isLoading,
    error,
  } = usePushNotifications();

  if (!isSupported) {
    return (
      <div className={cn('flex min-h-16 items-center gap-3 rounded-lg bg-muted/50 p-3', className)}>
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-muted">
          <Smartphone className="h-4 w-4 text-muted-foreground" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-muted-foreground">Thông báo đẩy</p>
          <p className="text-xs text-muted-foreground">Trình duyệt không hỗ trợ</p>
        </div>
      </div>
    );
  }

  if (permissionStatus === 'denied') {
    return (
      <div className={cn('flex min-h-16 items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3', className)}>
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-destructive/15">
          <BellOff className="h-4 w-4 text-destructive" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-destructive">Thông báo đã bị chặn</p>
          <p className="text-xs text-destructive">Vui lòng bật lại trong cài đặt trình duyệt</p>
        </div>
      </div>
    );
  }

  const handleToggle = async () => {
    if (isSubscribed) {
      await unsubscribe();
    } else {
      await requestPermission();
    }
  };

  return (
    <div
      className={cn(
        'flex min-h-16 items-center gap-3 rounded-lg border p-3 transition-colors',
        isSubscribed
          ? 'border-success/20 bg-success/5'
          : 'border-border bg-card',
        isLoading && 'opacity-60',
        className
      )}
    >
      <div className={cn(
        'flex h-9 w-9 items-center justify-center rounded-full',
        isSubscribed ? 'bg-success/10' : 'bg-muted'
      )}>
        {isLoading ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : isSubscribed ? (
          <Bell className="h-4 w-4 text-success" />
        ) : (
          <Bell className="h-4 w-4 text-muted-foreground" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <p className={cn('text-sm font-semibold', isSubscribed ? 'text-success' : 'text-foreground')}>
          Thông báo đẩy
        </p>
        <p className="text-xs text-foreground">
          {isSubscribed ? 'Đã bật — nhận thông báo ngay trên thiết bị' : 'Bật thông báo đẩy trên thiết bị'}
        </p>
        {error && <p className="text-xs text-destructive">{error}</p>}
      </div>
      <Switch
        className="shrink-0"
        checked={isSubscribed}
        onCheckedChange={() => { void handleToggle(); }}
        disabled={isLoading}
        aria-label={isSubscribed ? 'Tắt thông báo đẩy' : 'Bật thông báo đẩy'}
      />
    </div>
  );
};
