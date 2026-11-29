import { describe, expect, it, vi } from 'vitest';
import { authManager } from '@/lib/auth';
import { canAccess, validateModalPermissionSync } from '@/lib/modal-permissions';
import { getModalMetadata as getRouterMetadata } from '@/constants/modalRegistry';
import { getModalMetadata } from '@/constants/modalRegistry/index';

vi.mock('@/lib/auth', () => ({ authManager: { getUserRole: vi.fn() } }));

describe('self-account modal permissions', () => {
  it.each(['admin', 'quanly', 'ketoan', 'giamdoc', 'nhanvien'] as const)(
    'allows %s to open their own password form', (role) => {
      vi.mocked(authManager.getUserRole).mockReturnValue(role);
      expect(validateModalPermissionSync('change_password')).toBe(true);
      expect(getRouterMetadata('change_password')?.roles).toContain(role);
      expect(getModalMetadata('change_password').roles).toContain(role);
    },
  );

  it.each(['admin', 'quanly'] as const)('allows the existing %s self-profile modal', (role) => {
    vi.mocked(authManager.getUserRole).mockReturnValue(role);
    expect(validateModalPermissionSync('user_profile')).toBe(true);
  });

  it('grants giamdoc directory management but never user creation (PAYSUB-124)', () => {
    vi.mocked(authManager.getUserRole).mockReturnValue('giamdoc');
    expect(canAccess('read', 'User')).toBe(true);
    expect(canAccess('update', 'User')).toBe(true);
    // PAYSUB-124 (retest 1.19.34): creation is admin-only — no "Thêm người
    // dùng" and no ?modal=add_user for giamdoc.
    expect(canAccess('create', 'User')).toBe(false);
    expect(validateModalPermissionSync('add_user')).toBe(false);
    for (const modal of ['user_details', 'edit_user', 'reset_password']) {
      expect(validateModalPermissionSync(modal)).toBe(true);
    }
    expect(validateModalPermissionSync('user_profile')).toBe(false);
    expect(canAccess('update', 'Project')).toBe(false);
  });

  it('keeps add_user working for admin (PAYSUB-124 verify: admin van dung)', () => {
    vi.mocked(authManager.getUserRole).mockReturnValue('admin');
    expect(canAccess('create', 'User')).toBe(true);
    expect(validateModalPermissionSync('add_user')).toBe(true);
    // Both registries must agree on the admin-only gate.
    const metadata = getModalMetadata('add_user');
    expect(metadata.roles).toEqual(getRouterMetadata('add_user')?.roles);
    expect(metadata.roles).toEqual(['admin']);
  });

  it.each(['nhanvien', 'ketoan'] as const)(
    'does not grant %s user administration or new profile routes', (role) => {
      vi.mocked(authManager.getUserRole).mockReturnValue(role);
      expect(canAccess('update', 'User')).toBe(false);
      expect(canAccess('read', 'User')).toBe(false);
      for (const modal of ['add_user', 'edit_user', 'reset_password', 'user_details', 'user_profile']) {
        expect(validateModalPermissionSync(modal)).toBe(false);
      }
    },
  );

  it('requires authentication and keeps both registries aligned', () => {
    vi.mocked(authManager.getUserRole).mockReturnValue(null);
    expect(validateModalPermissionSync('change_password')).toBe(false);
    for (const modal of ['change_password', 'user_profile'] as const) {
      const metadata = getModalMetadata(modal);
      expect(metadata.roles).toEqual(getRouterMetadata(modal)?.roles);
      expect(metadata.permissions).toEqual({ action: modal === 'change_password' ? 'update' : 'read', subject: 'SelfAccount' });
    }
  });
});
