import { useEffect, useCallback } from 'react';
import { useNotificationToasts } from '@/hooks/useNotificationToasts';
import { useNotificationPageLoad } from '@/hooks/useNotificationPageLoad';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { useUnreadNotifications } from '@/hooks/api/useNotifications';
import { authManager } from '@/lib/auth';

interface NotificationProviderProps {
  children: React.ReactNode;
}

/**
 * Provider component that manages the full notification lifecycle:
 * - In-app toast notifications for new items
 * - Web push auto-subscription on login
 * - PWA badge count on app icon
 * - Foreground push handler (shows native notification even when app is open)
 */
export const NotificationProvider = ({ children }: NotificationProviderProps) => {
  const isAuthenticated = authManager.hasSession();
  const { isSubscribed, isSupported, requestPermission } = usePushNotifications();
  const { data: unreadData } = useUnreadNotifications(isAuthenticated);

  // Toast notifications for new items
  useNotificationToasts(isAuthenticated);

  // Force immediate fetch on load (consolidated from headers/nav)
  useNotificationPageLoad();

  // Auto-subscribe to push on login. Browsers only show the permission
  // prompt inside a user gesture (Firefox rejects any other call outright),
  // so re-subscribe silently only when the permission was already granted;
  // the first opt-in happens from the toggle in the notification sheet.
  useEffect(() => {
    if (!isAuthenticated || !isSupported) return;
    if (isSubscribed) return;
    if (Notification.permission !== 'granted') return;

    requestPermission();
  }, [isAuthenticated, isSupported, isSubscribed, requestPermission]);

  // Update PWA badge count (Android/iOS home screen icon)
  const updateBadge = useCallback(async (count: number) => {
    try {
      const nav = navigator as { setAppBadge?: (count: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
      if ('setAppBadge' in nav) {
        if (count > 0) {
          await nav.setAppBadge(count);
        } else {
          await nav.clearAppBadge();
        }
      }
    } catch {
      // Badge API not supported or failed — non-critical
    }
  }, []);

  // Keep badge count in sync with unread notifications
  useEffect(() => {
    if (!isAuthenticated) return;
    const count = unreadData?.count || 0;
    updateBadge(count);
  }, [unreadData?.count, isAuthenticated, updateBadge]);

  // Listen for messages from service worker (push received, notification clicked)
  useEffect(() => {
    if (!isSupported || !isAuthenticated) return;

    const handleMessage = async (event: MessageEvent) => {
      // Foreground push notification — the service worker already shows the
      // native notification via self.registration.showNotification(). No need
      // to create a duplicate here. Keeping this handler for future in-app
      // toasts / badge updates if needed.
      if (event.data?.type === 'PUSH_NOTIFICATION') {
        // Intentionally empty — SW handles native notification display.
        // This message is received for in-app awareness only (badge count, etc.)
      }
      // Notification click from SW — app is already focused, navigate
      if (event.data?.type === 'NOTIFICATION_CLICK') {
        const { url } = event.data.payload || {};
        if (url && url !== '/') {
          window.location.href = url;
        }
      }
    };

    navigator.serviceWorker?.addEventListener('message', handleMessage);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', handleMessage);
    };
  }, [isSupported, isAuthenticated]);

  return <>{children}</>;
};
