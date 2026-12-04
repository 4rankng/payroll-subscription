import { describe, expect, it, vi } from 'vitest';
import { authManager } from '@/lib/auth';
import { canAccess, validateModalPermissionSync } from '@/lib/modal-permissions';
import { getModalMetadata } from '@/constants/modalRegistry';

vi.mock('@/lib/auth', () => ({ authManager: { getUserRole: vi.fn() } }));

describe('self-account modal permissions', () => {
  it.each(['admin', 'quanly', 'ketoan', 'giamdoc', 'nhanvien'] as const)(
    'allows %s to open their own password form', (role) => {
      vi.mocked(authManager.getUserRole).mockReturnValue(role);
      expect(validateModalPermissionSync('change_password')).toBe(true);
      expect(getModalMetadata('change_password')?.roles).toContain(role);
    },
  );

  it.each(['admin', 'quanly'] as const)('allows the existing %s self-profile modal', (role) => {
    vi.mocked(authManager.getUserRole).mockReturnValue(role);
    expect(validateModalPermissionSync('user_profile')).toBe(true);
  });

  it('grants giamdoc full user management incl. creation (PAYSUB-38 AC-02)', () => {
    vi.mocked(authManager.getUserRole).mockReturnValue('giamdoc');
    expect(canAccess('read', 'User')).toBe(true);
    expect(canAccess('update', 'User')).toBe(true);
    // PRD §5.3: giamdoc sees "Thêm người dùng" and ?modal=add_user opens —
    // PAYSUB-38 AC-02 supersedes the PAYSUB-124 admin-only retest note.
    expect(canAccess('create', 'User')).toBe(true);
    expect(validateModalPermissionSync('add_user')).toBe(true);
    for (const modal of ['user_details', 'edit_user', 'reset_password']) {
      expect(validateModalPermissionSync(modal)).toBe(true);
    }
    expect(validateModalPermissionSync('user_profile')).toBe(false);
    expect(canAccess('update', 'Project')).toBe(false);
  });

  it('keeps add_user working for admin', () => {
    vi.mocked(authManager.getUserRole).mockReturnValue('admin');
    expect(canAccess('create', 'User')).toBe(true);
    expect(validateModalPermissionSync('add_user')).toBe(true);
    // Registry must gate add_user to admin + giamdoc.
    expect(getModalMetadata('add_user')?.roles).toEqual(['admin', 'giamdoc']);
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

  it('requires authentication and registers self-account modals', () => {
    vi.mocked(authManager.getUserRole).mockReturnValue(null);
    expect(validateModalPermissionSync('change_password')).toBe(false);
    for (const modal of ['change_password', 'user_profile'] as const) {
      expect(getModalMetadata(modal)?.requiresAuth).toBe(true);
    }
  });
});
