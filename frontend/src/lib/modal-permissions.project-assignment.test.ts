import { describe, expect, it, vi } from 'vitest';
import { authManager, type AppRole } from '@/lib/auth';
import { validateModalPermissionSync } from '@/lib/modal-permissions';
import { getModalMetadata } from '@/constants/modalRegistry';

vi.mock('@/lib/auth', () => ({
  authManager: { getUserRole: vi.fn() },
}));

describe('add employee to project modal permissions', () => {
  it.each(['admin', 'quanly'] as const)('allows the existing %s assignment workflow', (role) => {
    vi.mocked(authManager.getUserRole).mockReturnValue(role);
    expect(validateModalPermissionSync('add_employee_to_project')).toBe(true);
    expect(validateModalPermissionSync('add_employee_to_project', { projectId: '123' })).toBe(true);
  });

  it.each(['nhanvien', 'giamdoc', null] as Array<AppRole | null>)(
    'denies assignment access for %s',
    (role) => {
      vi.mocked(authManager.getUserRole).mockReturnValue(role);
      expect(validateModalPermissionSync('add_employee_to_project', { projectId: '123' })).toBe(false);
    },
  );

  it('registers the assignment modal for admin and quanly only', () => {
    const metadata = getModalMetadata('add_employee_to_project');
    expect(metadata?.roles).toEqual(expect.arrayContaining(['admin', 'quanly']));
  });
});
