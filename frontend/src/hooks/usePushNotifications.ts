import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '@/services/api/client';
import { API_ENDPOINTS } from '@/config/api.config';

interface PushSubscriptionKeys {
  p256dh: string;
  auth: string;
}

interface PushSubscriptionData {
  endpoint: string;
  keys: PushSubscriptionKeys;
}

// Convert base64 string to Uint8Array (needed for VAPID key)
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, '+')
    .replace(/_/g, '/');

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export type PushPermissionStatus = 'default' | 'granted' | 'denied' | 'unsupported';

// Module-level guard prevents duplicate calls across hook instances and StrictMode remounts
let _subscribing = false;

// Browsers keep the permission prompt open until the user answers, but a
// headless or blocked environment can leave Notification.requestPermission()
// pending forever. Bound the wait so the toggle never stays stuck in loading.
const PERMISSION_PROMPT_TIMEOUT_MS = 15_000;

type PermissionOutcome = NotificationPermission | 'timeout';

function withPermissionTimeout(
  promise: Promise<NotificationPermission>,
  ms: number,
): Promise<PermissionOutcome> {
  const { promise: outcome, resolve, reject } = Promise.withResolvers<PermissionOutcome>();
  const timer = setTimeout(() => resolve('timeout'), ms);
  promise.then(
    (value) => {
      clearTimeout(timer);
      resolve(value);
    },
    (error) => {
      clearTimeout(timer);
      reject(error);
    },
  );
  return outcome;
}

interface UsePushNotificationsReturn {
  /** Current permission status */
  permissionStatus: PushPermissionStatus;
  /** Whether the user is subscribed to push */
  isSubscribed: boolean;
  /** Whether push is supported on this browser/device */
  isSupported: boolean;
  /** Request permission and subscribe */
  requestPermission: () => Promise<boolean>;
  /** Unsubscribe from push notifications */
  unsubscribe: () => Promise<void>;
  /** Loading state */
  isLoading: boolean;
  /** Last failure message, already naming how to recover; null when none */
  error: string | null;
}

export function usePushNotifications(): UsePushNotificationsReturn {
  const [permissionStatus, setPermissionStatus] = useState<PushPermissionStatus>('default');
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSupported] = useState(() => {
    if (typeof window === 'undefined') return false;
    return 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  });

  // Check current permission and subscription status on mount
  useEffect(() => {
    if (!isSupported) {
      setPermissionStatus('unsupported');
      return;
    }

    // Check notification permission
    if (Notification.permission === 'granted') {
      setPermissionStatus('granted');
    } else if (Notification.permission === 'denied') {
      setPermissionStatus('denied');
    } else {
      setPermissionStatus('default');
    }

    // Check if already subscribed
    checkSubscription();
  }, [isSupported]);

  const checkSubscription = async () => {
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      setIsSubscribed(!!subscription);
    } catch {
      // SW not ready yet
    }
  };

  const getVAPIDKey = async (): Promise<string | null> => {
    try {
      // VAPID endpoint returns raw {publicKey: "..."}, not the standard {status, data} envelope
      const response = await apiClient.rawRequest<{ publicKey: string }>({
        method: 'GET',
        url: API_ENDPOINTS.push.vapidKey,
      });
      return response.publicKey;
    } catch {
      console.error('Failed to fetch VAPID public key');
      return null;
    }
  };

  const sendSubscriptionToServer = async (subscription: PushSubscriptionData) => {
    await apiClient.post(API_ENDPOINTS.push.subscribe, {
      endpoint: subscription.endpoint,
      keys: subscription.keys,
      deviceType: /iPhone|iPad|iPod/.test(navigator.userAgent) ? 'ios' :
                  /Android/.test(navigator.userAgent) ? 'android' : 'web',
    });
  };

  const requestPermission = useCallback(async (): Promise<boolean> => {
    if (!isSupported || _subscribing) return false;
    _subscribing = true;
    setIsLoading(true);
    setError(null);
    try {
      // NOTE: this must run synchronously inside a user-gesture handler —
      // Firefox rejects permission requests outside one ("may only be
      // requested from inside a short running user-generated event handler").
      const permission = await withPermissionTimeout(
        Notification.requestPermission(),
        PERMISSION_PROMPT_TIMEOUT_MS,
      );

      if (permission === 'timeout') {
        setError('Trình duyệt không phản hồi yêu cầu quyền thông báo. Bấm bật lại để thử lại.');
        setPermissionStatus('default');
        return false;
      }

      if (permission !== 'granted') {
        setPermissionStatus(permission === 'denied' ? 'denied' : 'default');
        if (permission !== 'denied') {
          setError('Chưa nhận được quyền thông báo từ trình duyệt. Bấm bật lại để cấp quyền.');
        }
        return false;
      }

      setPermissionStatus('granted');

      const vapidKey = await getVAPIDKey();
      if (!vapidKey) {
        console.error('Push notifications not configured on server');
        setError('Máy chủ chưa cấu hình thông báo đẩy. Liên hệ quản trị viên để bật tính năng.');
        return false;
      }

      const registration = await navigator.serviceWorker.ready;
      const applicationServerKey = urlBase64ToUint8Array(vapidKey) as BufferSource;

      // Subscribe, clearing any stale subscription bound to a different applicationServerKey.
      // Browsers throw InvalidStateError ("A subscription with a different applicationServerKey
      // already exists") when the VAPID key changed (e.g. rotated server-side); unsubscribe the
      // old one (locally + server-side) and retry once.
      let subscription: PushSubscription;
      try {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        });
      } catch (subscribeError) {
        const existing = await registration.pushManager.getSubscription();
        if (!existing) throw subscribeError;
        await existing.unsubscribe();
        try {
          await apiClient.post(API_ENDPOINTS.push.unsubscribe, { endpoint: existing.endpoint });
        } catch {
          // Best-effort server cleanup; proceed to re-subscribe regardless.
        }
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey,
        });
      }

      const subData = subscription.toJSON() as unknown as PushSubscriptionData;
      await sendSubscriptionToServer(subData);

      setIsSubscribed(true);
      return true;
    } catch (error) {
      console.error('Failed to subscribe to push notifications:', error);
      setError('Không thể đăng ký thông báo đẩy. Bấm bật lại để thử lại.');
      return false;
    } finally {
      _subscribing = false;
      setIsLoading(false);
    }
  }, [isSupported]);

  const unsubscribe = useCallback(async () => {
    if (_subscribing) return;
    _subscribing = true;
    setIsLoading(true);
    setError(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();

      if (subscription) {
        const endpoint = subscription.endpoint;
        await subscription.unsubscribe();

        await apiClient.post(API_ENDPOINTS.push.unsubscribe, { endpoint });
      }

      setIsSubscribed(false);
    } catch (error) {
      console.error('Failed to unsubscribe:', error);
      setError('Không thể tắt thông báo đẩy. Bấm tắt lại để thử lại.');
    } finally {
      _subscribing = false;
      setIsLoading(false);
    }
  }, []);

  return {
    permissionStatus,
    isSubscribed,
    isSupported,
    requestPermission,
    unsubscribe,
    isLoading,
    error,
  };
}
