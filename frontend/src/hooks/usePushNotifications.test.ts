import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { apiClient } from '@/services/api/client';
import { usePushNotifications } from './usePushNotifications';

const requestPermissionMock = vi.fn();

vi.mock('@/services/api/client', () => ({
  apiClient: {
    rawRequest: vi.fn(),
    post: vi.fn(),
  },
}));

type PushManagerStub = {
  getSubscription: Mock;
  subscribe: Mock;
};

function stubBrowserSupport(pushManager: PushManagerStub) {
  vi.stubGlobal('Notification', {
    permission: 'default',
    requestPermission: requestPermissionMock,
  });
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager }) },
  });
}

const jsonSub = {
  endpoint: 'https://push.example/endpoint-1',
  keys: { p256dh: 'key', auth: 'auth' },
};

describe('usePushNotifications', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    requestPermissionMock.mockReset();
    vi.mocked(apiClient.rawRequest).mockReset();
    vi.mocked(apiClient.post).mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks for permission synchronously from the user gesture, then recovers when the prompt never settles', async () => {
    // The permission prompt call must run before any await — Firefox rejects
    // it outside a short user-gesture handler. A never-settling prompt must
    // not leave the toggle stuck in loading.
    requestPermissionMock.mockReturnValue(new Promise(() => {}));
    stubBrowserSupport({
      getSubscription: vi.fn().mockResolvedValue(null),
      subscribe: vi.fn(),
    });

    const { result } = renderHook(() => usePushNotifications());

    let pending: Promise<boolean>;
    act(() => {
      pending = result.current.requestPermission();
    });

    // Synchronous invocation inside the click handler — before any await.
    expect(requestPermissionMock).toHaveBeenCalledOnce();
    expect(result.current.isLoading).toBe(true);

    await act(async () => {
      vi.advanceTimersByTime(15_000);
      await pending;
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.isSubscribed).toBe(false);
    expect(result.current.error).toBe(
      'Trình duyệt không phản hồi yêu cầu quyền thông báo. Bấm bật lại để thử lại.',
    );
  });

  it('surfaces a recovery message when the user dismisses the permission prompt', async () => {
    requestPermissionMock.mockResolvedValue('default');
    stubBrowserSupport({
      getSubscription: vi.fn().mockResolvedValue(null),
      subscribe: vi.fn(),
    });

    const { result } = renderHook(() => usePushNotifications());

    await act(async () => {
      await result.current.requestPermission();
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.permissionStatus).toBe('default');
    expect(result.current.error).toBe(
      'Chưa nhận được quyền thông báo từ trình duyệt. Bấm bật lại để cấp quyền.',
    );
  });

  it('registers the subscription when permission is granted', async () => {
    requestPermissionMock.mockResolvedValue('granted');
    vi.mocked(apiClient.rawRequest).mockResolvedValue({ publicKey: 'vapid-public-key' });
    vi.mocked(apiClient.post).mockResolvedValue({ status: 'success' });
    stubBrowserSupport({
      getSubscription: vi.fn().mockResolvedValue(null),
      subscribe: vi.fn().mockResolvedValue({ toJSON: () => jsonSub }),
    });

    const { result } = renderHook(() => usePushNotifications());

    await act(async () => {
      await result.current.requestPermission();
    });

    expect(result.current.isSubscribed).toBe(true);
    expect(result.current.error).toBeNull();
    expect(apiClient.post).toHaveBeenCalledWith(
      '/push/subscribe',
      expect.objectContaining({ endpoint: jsonSub.endpoint }),
    );
  });

  it('resets loading and shows an error when subscribing fails', async () => {
    requestPermissionMock.mockResolvedValue('granted');
    vi.mocked(apiClient.rawRequest).mockResolvedValue({ publicKey: 'vapid-public-key' });
    stubBrowserSupport({
      getSubscription: vi.fn().mockResolvedValue(null),
      subscribe: vi.fn().mockRejectedValue(new Error('AbortError: Error retrieving push subscription.')),
    });

    const { result } = renderHook(() => usePushNotifications());

    await act(async () => {
      await result.current.requestPermission();
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.isSubscribed).toBe(false);
    expect(result.current.error).toBe('Không thể đăng ký thông báo đẩy. Bấm bật lại để thử lại.');
  });
});
