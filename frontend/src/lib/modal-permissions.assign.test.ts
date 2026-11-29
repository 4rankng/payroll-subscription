import { describe, expect, it, vi } from 'vitest';
import { authManager } from '@/lib/auth';
import { canAccess, validateModalPermissionSync } from '@/lib/modal-permissions';

vi.mock('@/lib/auth', () => ({ authManager: { getUserRole: vi.fn() } }));

// PAYSUB-105: the deep-linked "Gán dự án" dialog must pass the same gate
// SecureModalProvider checks (validateModalPermissionSync). When the gate
// disagrees with the roles matrix, the dialog opens anyway but a spurious
// "Không có quyền truy cập" toast fires alongside it.
describe('project_assignment modal gate (PAYSUB-105)', () => {
  it.each(['admin', 'quanly', 'giamdoc'] as const)(
    'lets %s open the assign dialog without a permission toast',
    (role) => {
      vi.mocked(authManager.getUserRole).mockReturnValue(role);
      expect(validateModalPermissionSync('project_assignment')).toBe(true);
    },
  );

  it('scopes the assign dialog to employee management for giamdoc (KB ruling 29/11)', () => {
    vi.mocked(authManager.getUserRole).mockReturnValue('giamdoc');
    expect(canAccess('update', 'Employee')).toBe(true);
    // Assigning employees is not project editing — giamdoc still cannot edit
    // projects, so no gate keyed on 'update Project' may open for them.
    expect(canAccess('update', 'Project')).toBe(false);
  });

  it.each(['ketoan', 'nhanvien'] as const)(
    'keeps %s out of the assign dialog',
    (role) => {
      vi.mocked(authManager.getUserRole).mockReturnValue(role);
      expect(validateModalPermissionSync('project_assignment')).toBe(false);
    },
  );
});
