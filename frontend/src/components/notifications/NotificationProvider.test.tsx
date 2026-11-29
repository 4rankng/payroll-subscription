import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const requestPermissionMock = vi.fn();

vi.mock('@/lib/auth', () => ({
  authManager: { hasSession: () => true },
}));
vi.mock('@/hooks/useNotificationToasts', () => ({
  useNotificationToasts: vi.fn(),
}));
vi.mock('@/hooks/useNotificationPageLoad', () => ({
  useNotificationPageLoad: vi.fn(),
}));
vi.mock('@/hooks/api/useNotifications', () => ({
  useUnreadNotifications: vi.fn(() => ({ data: { count: 0 } })),
}));
vi.mock('@/hooks/usePushNotifications', () => ({
  usePushNotifications: vi.fn(() => ({
    permissionStatus: 'default',
    isSubscribed: false,
    isSupported: true,
    requestPermission: requestPermissionMock,
    unsubscribe: vi.fn(),
    isLoading: false,
    error: null,
  })),
}));

import { NotificationProvider } from './NotificationProvider';

function setNotificationPermission(permission: NotificationPermission) {
  vi.stubGlobal('Notification', { permission });
}

describe('NotificationProvider push auto-subscribe', () => {
  beforeEach(() => {
    requestPermissionMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('never requests the permission prompt outside a user gesture', async () => {
    // Firefox rejects Notification.requestPermission() outside a short
    // user-gesture handler, so the provider must stay silent while the
    // permission is still 'default' — the prompt belongs to the toggle click.
    setNotificationPermission('default');

    render(
      <NotificationProvider>
        <div />
      </NotificationProvider>,
    );

    await waitFor(() => {
      expect(requestPermissionMock).not.toHaveBeenCalled();
    });
  });

  it('silently re-subscribes when the permission was already granted', async () => {
    setNotificationPermission('granted');

    render(
      <NotificationProvider>
        <div />
      </NotificationProvider>,
    );

    await waitFor(() => {
      expect(requestPermissionMock).toHaveBeenCalledOnce();
    });
  });
});
