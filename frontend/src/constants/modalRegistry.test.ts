import { describe, expect, it } from 'vitest';
import { getModalMetadata, MODAL_IDS } from './modalRegistry';

// The modal gate resolves roles from this registry (ModalRouter and
// useModalNavigation both deny with "Không có quyền truy cập" when the role is
// missing). giamdoc must stay listed so per-entry "Duyệt & Lưu" remains
// reachable; admin/quanly keep their existing entry flows.
describe('timesheet_entry modal gate', () => {
  it('grants entry-modal access to admin, quanly and giamdoc', () => {
    const metadata = getModalMetadata(MODAL_IDS.TIMESHEET_ENTRY);
    expect(metadata).not.toBeNull();
    expect(metadata!.roles).toEqual(expect.arrayContaining(['admin', 'quanly', 'giamdoc']));
  });
});

// The Gán dự án dialog opens through this gate (useModalNavigation role
// check); giamdoc manages employee project assignments per the KB ruling and
// must not be bounced with "Không có quyền truy cập".
describe('project_assignment modal gate', () => {
  it('grants the assign dialog to admin, quanly and giamdoc', () => {
    const metadata = getModalMetadata(MODAL_IDS.PROJECT_ASSIGNMENT);
    expect(metadata).not.toBeNull();
    expect(metadata!.roles).toEqual(expect.arrayContaining(['admin', 'quanly', 'giamdoc']));
  });
});
