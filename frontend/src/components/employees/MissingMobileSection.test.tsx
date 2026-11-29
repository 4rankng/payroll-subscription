import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  useMissingMobile,
  useDuplicateMobiles,
} from '@/hooks/employees/useMissingMobile';
import { useIsMobile } from '@/hooks/useBreakpoint';
import { canPartnerManageProject } from '@/lib/permissions';
import { VIETNAMESE_EMPLOYEE_LABELS } from '@/types/api/employee.types';
import type { Employee, DuplicateMobileGroup } from '@/types/api/employee.types';
import { MissingMobileSection } from './MissingMobileSection';

const { xlsxMocks } = vi.hoisted(() => ({
  xlsxMocks: {
    aoa: [] as unknown[][],
    writeFile: vi.fn(),
  },
}));

vi.mock('@/lib/xlsx-loader', () => ({
  getXLSX: async () => ({
    utils: {
      book_new: () => ({}),
      aoa_to_sheet: (rows: unknown[][]) => {
        xlsxMocks.aoa = rows;
        return {};
      },
      book_append_sheet: vi.fn(),
    },
    writeFile: xlsxMocks.writeFile,
  }),
}));

vi.mock('@/hooks/employees/useMissingMobile', () => ({
  useMissingMobile: vi.fn(),
  useDuplicateMobiles: vi.fn(),
}));

vi.mock('@/hooks/useBreakpoint', () => ({
  useIsMobile: vi.fn(),
}));

vi.mock('@/lib/permissions', () => ({
  canPartnerManageProject: vi.fn(() => true),
}));

vi.mock('@/components/modals/ImportMobilesModal', () => ({
  ImportMobilesModal: ({ open }: { open: boolean }) =>
    open ? <div data-testid="import-mobiles-modal" /> : null,
}));

const missingEmployees = [
  {
    id: 1,
    fullname: 'Nguyễn Thị Không SĐT',
    cccd: '001',
    mobile: '',
    current_projects: [],
  },
  {
    id: 2,
    fullname: 'Trần Văn Chưa Có SĐT',
    cccd: '002',
    mobile: '',
    current_projects: [],
  },
] as Employee[];

const duplicateGroups: DuplicateMobileGroup[] = [
  {
    mobile: '0912345678',
    employees: [
      { id: 3, fullname: 'Lê Văn Trùng Một' },
      { id: 4, fullname: 'Lê Văn Trùng Hai' },
    ],
    hidden_count: 2,
  },
  {
    mobile: '0987654321',
    employees: [{ id: 5, fullname: 'Phạm Thị Năm' }],
    hidden_count: 1,
  },
];

describe('MissingMobileSection', () => {
  beforeEach(() => {
    vi.mocked(useMissingMobile).mockReturnValue({
      employees: missingEmployees,
      totalCount: missingEmployees.length,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    vi.mocked(useDuplicateMobiles).mockReturnValue({
      groups: duplicateGroups,
      totalEmployees: 3,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    vi.mocked(useIsMobile).mockReturnValue(false);
    xlsxMocks.aoa = [];
    xlsxMocks.writeFile.mockClear();
    window.localStorage.clear();
  });

  it('renders nothing while loading (no dead card)', () => {
    vi.mocked(useMissingMobile).mockReturnValue({
      employees: [],
      totalCount: 0,
      isLoading: true,
      error: null,
      refetch: vi.fn(),
    });
    vi.mocked(useDuplicateMobiles).mockReturnValue({
      groups: [],
      totalEmployees: 0,
      isLoading: true,
      error: null,
      refetch: vi.fn(),
    });

    const { container } = render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when both lists are clean (no dead card)', () => {
    vi.mocked(useMissingMobile).mockReturnValue({
      employees: [],
      totalCount: 0,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    vi.mocked(useDuplicateMobiles).mockReturnValue({
      groups: [],
      totalEmployees: 0,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    const { container } = render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('shows split counts per kind in the header and explains why it matters', () => {
    render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );

    // Header chips render the label and its count as separate nodes, so match
    // on the chip element rather than one concatenated string.
    const headerChips = screen.getAllByText(
      (_, el) =>
        el?.tagName === 'SPAN' &&
        /^(Thiếu số điện thoại|Số điện thoại trùng)\s*\d+$/.test(el.textContent ?? ''),
    );
    expect(headerChips.map(c => c.textContent)).toEqual(
      expect.arrayContaining(['Thiếu số điện thoại2', 'Số điện thoại trùng3']),
    );
    expect(screen.getByText(/không thể đăng nhập bằng SĐT/)).toBeInTheDocument();
  });

  it('groups duplicate rows under their shared number and names co-holders', () => {
    // Rows only carry activation semantics (and their accessible name) when
    // an onEmployeeClick handler is supplied — same as the cloned section.
    render(
      <MemoryRouter><MissingMobileSection onEmployeeClick={vi.fn()} /></MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xem danh sách' }));

    const region = screen.getByRole('region', {
      name: 'Danh sách số điện thoại trùng',
    });

    // The group header counts every holder of the number: in-scope members
    // plus the ones outside the caller's scope.
    expect(within(region).getByText('4 nhân viên dùng chung')).toBeInTheDocument();

    // One row per in-scope member: each names its in-scope co-holders and
    // counts the out-of-scope ones without ever inventing names for them.
    const row = within(region).getByRole('row', {
      name: 'Mở thông tin nhân viên Lê Văn Trùng Một',
    });
    expect(within(row).getByText('Dùng chung với: Lê Văn Trùng Hai')).toBeInTheDocument();
    expect(within(row).getByText('2 nhân viên ngoài phạm vi')).toBeInTheDocument();

    // A member whose only co-holders are out of scope shows just the count.
    const hiddenOnlyRow = within(region).getByRole('row', {
      name: 'Mở thông tin nhân viên Phạm Thị Năm',
    });
    expect(within(hiddenOnlyRow).queryByText(/Dùng chung với/)).not.toBeInTheDocument();
    expect(within(hiddenOnlyRow).getByText('1 nhân viên ngoài phạm vi')).toBeInTheDocument();
  });

  it('keeps optional row activation available to pointer and keyboard users', () => {
    const handleEmployeeClick = vi.fn();
    render(
      <MemoryRouter><MissingMobileSection onEmployeeClick={handleEmployeeClick} /></MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xem danh sách' }));

    const row = screen.getByRole('row', {
      name: 'Mở thông tin nhân viên Nguyễn Thị Không SĐT',
    });
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: 'Enter' });

    expect(handleEmployeeClick).toHaveBeenCalledTimes(2);
    expect(handleEmployeeClick).toHaveBeenLastCalledWith(missingEmployees[0]);

    // Duplicate rows only carry id + fullname from the API; the click payload
    // fills the remaining Employee fields with empty values.
    const duplicateRow = screen.getByRole('row', {
      name: 'Mở thông tin nhân viên Lê Văn Trùng Một',
    });
    fireEvent.click(duplicateRow);
    expect(handleEmployeeClick).toHaveBeenLastCalledWith({
      id: 3,
      fullname: 'Lê Văn Trùng Một',
      cccd: '',
      current_projects: [],
    });
  });

  it('switches to card lists on phones but keeps collision groups intact', () => {
    const handleEmployeeClick = vi.fn();
    vi.mocked(useIsMobile).mockReturnValue(true);
    render(
      <MemoryRouter><MissingMobileSection onEmployeeClick={handleEmployeeClick} /></MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xem danh sách' }));

    // Phones get card lists; the table is a desktop-density view — only one
    // variant exists in the DOM at a time.
    expect(screen.queryByRole('row')).not.toBeInTheDocument();
    expect(
      screen.getByRole('list', { name: 'Danh sách nhân viên thiếu số điện thoại' }),
    ).toBeInTheDocument();

    // Duplicate cards still lead with the shared number (group header + one
    // card per in-scope member).
    expect(screen.getAllByText('0912345678')).toHaveLength(3);
    expect(screen.getByText('4 nhân viên dùng chung')).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Mở thông tin nhân viên Lê Văn Trùng Một' }),
    );
    expect(handleEmployeeClick).toHaveBeenCalledWith({
      id: 3,
      fullname: 'Lê Văn Trùng Một',
      cccd: '',
      current_projects: [],
    });
  });

  it('opens the bulk phone import from the header button', () => {
    render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );

    expect(screen.queryByTestId('import-mobiles-modal')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Nhập SĐT hàng loạt' }));
    expect(screen.getByTestId('import-mobiles-modal')).toBeInTheDocument();
  });

  it('hides the bulk import entry from read-only roles (no 403 trap)', () => {
    vi.mocked(canPartnerManageProject).mockReturnValueOnce(false);
    render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );

    expect(screen.queryByRole('button', { name: 'Nhập SĐT hàng loạt' })).not.toBeInTheDocument();
  });

  it('gives every desktop row a one-click Cập nhật SĐT action', () => {
    const handleEmployeeClick = vi.fn();
    render(
      <MemoryRouter><MissingMobileSection onEmployeeClick={handleEmployeeClick} /></MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xem danh sách' }));

    const action = screen.getByRole('button', { name: 'Cập nhật SĐT cho Nguyễn Thị Không SĐT' });
    fireEvent.click(action);
    expect(handleEmployeeClick).toHaveBeenCalledWith(missingEmployees[0]);
  });

  it('switches the inline lists via the count pill tabs and back to both', () => {
    render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xem danh sách' }));

    // Default: both lists visible.
    expect(screen.getByRole('region', { name: 'Danh sách nhân viên thiếu số điện thoại' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Danh sách số điện thoại trùng' })).toBeInTheDocument();

    // Narrowing to duplicates hides the missing list.
    fireEvent.click(screen.getByRole('button', { name: /Thiếu số điện thoại/ }));
    expect(screen.getByRole('button', { name: /Thiếu số điện thoại/ })).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.queryByRole('region', { name: 'Danh sách số điện thoại trùng' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Danh sách nhân viên thiếu số điện thoại' }),
    ).toBeInTheDocument();

    // Tapping the active pill again restores both lists.
    fireEvent.click(screen.getByRole('button', { name: /Thiếu số điện thoại/ }));
    expect(
      screen.getByRole('region', { name: 'Danh sách số điện thoại trùng' }),
    ).toBeInTheDocument();
  });

  it('exports the missing-mobile list to Excel with rows matching the display (PAYSUB-46)', async () => {
    const scheduleKey = Object.keys(VIETNAMESE_EMPLOYEE_LABELS.schedule)[0];
    const scheduleLabel = VIETNAMESE_EMPLOYEE_LABELS.schedule[scheduleKey];
    vi.mocked(useMissingMobile).mockReturnValue({
      employees: [
        {
          id: 1,
          fullname: 'Nguyễn Thị Không SĐT',
          cccd: '001',
          mobile: '',
          current_projects: [
            {
              code: 'LGD',
              name: 'Nhân viên sản xuất',
              payment_schedule: scheduleKey,
              position: 'Phổ thông',
            },
          ],
        },
        {
          id: 2,
          fullname: 'Trần Văn Chưa Có SĐT',
          cccd: '002',
          mobile: '',
          current_projects: [],
        },
      ] as Employee[],
      totalCount: 2,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });

    render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xem danh sách' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Xuất Excel danh sách thiếu số điện thoại' }),
    );

    await waitFor(() => expect(xlsxMocks.writeFile).toHaveBeenCalled());
    expect(xlsxMocks.writeFile).toHaveBeenCalledWith(
      expect.anything(),
      'danh-sach-thieu-sdt.xlsx',
    );
    expect(xlsxMocks.aoa).toEqual([
      ['STT', 'Họ và tên', 'CCCD', 'Dự án hiện tại'],
      [1, 'Nguyễn Thị Không SĐT', '001', `LGD Nhân viên sản xuất ${scheduleLabel} • Phổ thông`],
      [2, 'Trần Văn Chưa Có SĐT', '002', 'Chưa có dự án'],
    ]);
  });

  it('exports the duplicate-mobile list to Excel with rows matching the display (PAYSUB-46)', async () => {
    render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Xem danh sách' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Xuất Excel danh sách số điện thoại trùng' }),
    );

    await waitFor(() => expect(xlsxMocks.writeFile).toHaveBeenCalled());
    expect(xlsxMocks.writeFile).toHaveBeenCalledWith(
      expect.anything(),
      'danh-sach-trung-sdt.xlsx',
    );
    // Same rows the tables render: per-group STT, shared number, and the
    // co-holder text including the out-of-scope holder count.
    expect(xlsxMocks.aoa).toEqual([
      ['STT', 'Họ và tên', 'Số điện thoại', 'Dùng chung với'],
      [1, 'Lê Văn Trùng Một', '0912345678', 'Dùng chung với: Lê Văn Trùng Hai — 2 nhân viên ngoài phạm vi'],
      [2, 'Lê Văn Trùng Hai', '0912345678', 'Dùng chung với: Lê Văn Trùng Một — 2 nhân viên ngoài phạm vi'],
      [1, 'Phạm Thị Năm', '0987654321', '1 nhân viên ngoài phạm vi'],
    ]);
  });

  it('collapses to one compact line on phones, expanding shows the full alert (PAYSUB-58)', () => {
    vi.mocked(useIsMobile).mockReturnValue(true);
    render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );

    // Collapsed: counts on one line, no description, no pills.
    expect(screen.getByText('Thiếu SĐT 2 · Trùng 3')).toBeInTheDocument();
    expect(screen.queryByText(/không thể đăng nhập bằng SĐT/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Thiếu số điện thoại/ })).not.toBeInTheDocument();

    // "Xem" opens the full alert: description, pills and lists.
    fireEvent.click(screen.getByRole('button', { name: 'Xem danh sách' }));
    expect(screen.getByText(/không thể đăng nhập bằng SĐT/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Thiếu số điện thoại/ })).toBeInTheDocument();
  });

  it('hides on phones after dismissal and returns only when the counts change (PAYSUB-58)', () => {
    vi.mocked(useIsMobile).mockReturnValue(true);
    const first = render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Ẩn cảnh báo cho đến khi số liệu thay đổi' }),
    );
    expect(screen.queryByText(/Thiếu SĐT/)).not.toBeInTheDocument();

    // Same counts after a remount: the dismissal persists.
    first.unmount();
    const second = render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );
    expect(screen.queryByText(/Thiếu SĐT/)).not.toBeInTheDocument();

    // Counts changed: the warning comes back with the new figures.
    vi.mocked(useDuplicateMobiles).mockReturnValue({
      groups: duplicateGroups,
      totalEmployees: 4,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    });
    second.unmount();
    render(
      <MemoryRouter><MissingMobileSection /></MemoryRouter>,
    );
    expect(screen.getByText('Thiếu SĐT 2 · Trùng 4')).toBeInTheDocument();
  });
});
