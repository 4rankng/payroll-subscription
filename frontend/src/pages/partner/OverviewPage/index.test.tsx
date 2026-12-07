import type { ReactNode } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { UseQueryResult } from '@tanstack/react-query';
import { useBillingKySummary } from '@/hooks/api/useBillingDashboard';
import type { DashboardKySummary } from '@/services/api/billing.service';
import FeeInsightsPage from '.';

// Regression (staging report): a failing billing endpoint whose body carries
// no message (proxy 502/504 HTML, empty panic JSON) rendered the alert as
// "Không thể tải dữ liệu tổng quan: " with an empty tail. The page must fall
// back to the HTTP status or a connection notice.

vi.mock('@/hooks/api/useBillingDashboard', () => ({
  useBillingKySummary: vi.fn(),
}));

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

vi.mock('@/components/shared/PageHeader', () => ({
  PageHeader: ({ title }: { title: ReactNode }) => <h1>{title}</h1>,
}));

const mockHooks = () => {
  vi.mocked(useBillingKySummary).mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: true,
    // Deliberately messageless: what axios rejects for a truthy-but-empty
    // error body (`error.response?.data || error`).
    error: { status: 'error', http_status: 502 },
  } as unknown as UseQueryResult<DashboardKySummary>);
};

describe('FeeInsightsPage error alert', () => {
  it('falls back to the HTTP status when the error body has no message', () => {
    mockHooks();
    render(<MemoryRouter><FeeInsightsPage /></MemoryRouter>);

    const alert = screen.getByText(/Không thể tải dữ liệu tổng quan:/);
    expect(alert).toHaveTextContent('Lỗi máy chủ (HTTP 502)');
  });

  it('shows the server message when the error body carries one', () => {
    mockHooks();
    vi.mocked(useBillingKySummary).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { status: 'error', message: 'Kỳ chưa chốt', http_status: 409 },
    } as unknown as ReturnType<typeof useBillingKySummary>);
    render(<MemoryRouter><FeeInsightsPage /></MemoryRouter>);

    const alert = screen.getByText(/Không thể tải dữ liệu tổng quan:/);
    expect(alert).toHaveTextContent('Kỳ chưa chốt');
  });

  it('falls back to a connection notice when there is no HTTP status', () => {
    mockHooks();
    vi.mocked(useBillingKySummary).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { status: 'error' },
    } as unknown as ReturnType<typeof useBillingKySummary>);
    render(<MemoryRouter><FeeInsightsPage /></MemoryRouter>);

    const alert = screen.getByText(/Không thể tải dữ liệu tổng quan:/);
    expect(alert).toHaveTextContent('Lỗi kết nối đến máy chủ.');
  });

  it('offers a retry button that refetches the summary', () => {
    const refetch = vi.fn().mockResolvedValue({});
    vi.mocked(useBillingKySummary).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      error: { status: 'error', http_status: 502 },
      refetch,
    } as unknown as UseQueryResult<DashboardKySummary>);
    render(<MemoryRouter><FeeInsightsPage /></MemoryRouter>);

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});

// The fee trend chart and the monthly fee report panel are removed from the
// dashboard (product decision, 2026-12): the Kỳ table, period selector and
// exports are the page's remaining blocks.
const okMonths = Array.from({ length: 13 }, (_, i) => {
  const d = new Date(Date.UTC(2025, i)); // 2025-01 .. 2026-01
  const workMonth = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  return {
    work_month: workMonth,
    counts: workMonth === '2026-01' ? { '4': 20 } : {},
  };
});

const mockLoadedSummary = () => {
  vi.mocked(useBillingKySummary).mockReturnValue({
    data: { months: okMonths, fee_per_employee_per_ky_vnd: 10000 },
    isLoading: false,
    isError: false,
  } as unknown as UseQueryResult<DashboardKySummary>);
};

describe('FeeInsightsPage dashboard blocks', () => {
  it('renders the Kỳ table with the period selector', () => {
    mockLoadedSummary();
    render(<MemoryRouter><FeeInsightsPage /></MemoryRouter>);

    // Table present with its per-Kỳ headers.
    expect(screen.getByRole('columnheader', { name: 'Tháng' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Phí tháng (₫)' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader', { name: /^Kỳ \d$/ }).length).toBe(4);
    // Period selector reachable as a radiogroup with the default selected.
    expect(screen.getByRole('radiogroup', { name: 'Chọn kỳ xem' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '12 tháng gần nhất' })).toHaveAttribute('data-state', 'on');
    // Fee trend chart and fee report panel stay removed (product decision).
    expect(screen.queryByText(/Xu hướng phí theo tháng/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Báo cáo phí tháng/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tạo / cập nhật báo cáo' })).not.toBeInTheDocument();
    // Recon cards stay removed (PAYSUB-139).
    expect(screen.queryByText(/Chờ file/)).not.toBeInTheDocument();
  });

  it('defaults to the trailing 12 months of the fetched window', () => {
    mockLoadedSummary();
    render(<MemoryRouter><FeeInsightsPage /></MemoryRouter>);

    // 13 fetched months → the first month of the window is filtered out.
    expect(screen.queryByText('T01/2025')).not.toBeInTheDocument();
    expect(screen.getByText('T02/2025')).toBeInTheDocument();
    expect(screen.getByText('T01/2026')).toBeInTheDocument();
    // Body rows only: header row + footer row excluded.
    expect(screen.getAllByRole('row')).toHaveLength(14);
    // Tổng cộng aggregates only the visible months (20 NV×kỳ in 2026-01):
    // the amount shows in the T01/2026 row and again in the footer.
    expect(screen.getAllByText('200.000')).toHaveLength(2);
  });

  it('exports the visible fee table to Excel (PAYSUB-156)', async () => {
    mockLoadedSummary();
    render(<MemoryRouter><FeeInsightsPage /></MemoryRouter>);

    xlsxMocks.aoa = [];
    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));
    await waitFor(() => expect(xlsxMocks.writeFile).toHaveBeenCalled());

    // Header + the 12 trailing months + Tổng cộng.
    expect(xlsxMocks.aoa).toHaveLength(14);
    expect(xlsxMocks.aoa[0]).toEqual(['Tháng', 'Kỳ 1', 'Kỳ 2', 'Kỳ 3', 'Kỳ 4', 'Tổng', 'Phí tháng (₫)']);
    expect(xlsxMocks.aoa[1]?.[0]).toBe('T02/2025');
    // 20 NV×kỳ in T01/2026 × 10.000₫ — month row and Tổng cộng agree with the table.
    expect(xlsxMocks.aoa[12]).toEqual(['T01/2026', 0, 0, 0, 20, 20, 200000]);
    expect(xlsxMocks.aoa[13]).toEqual(['Tổng cộng', 0, 0, 0, 20, 20, 200000]);
    expect(xlsxMocks.writeFile).toHaveBeenCalledWith(expect.anything(), 'phi-thang-12-thang-gan-nhat.xlsx');
  });

  it('exports only the selected year when the period changes (PAYSUB-156)', async () => {
    mockLoadedSummary();
    render(<MemoryRouter><FeeInsightsPage /></MemoryRouter>);

    fireEvent.click(screen.getByRole('radio', { name: '2026' }));
    xlsxMocks.aoa = [];
    fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));
    await waitFor(() => expect(xlsxMocks.writeFile).toHaveBeenCalled());

    // Header + T01/2026 + Tổng cộng.
    expect(xlsxMocks.aoa).toHaveLength(3);
    expect(xlsxMocks.writeFile).toHaveBeenCalledWith(expect.anything(), 'phi-thang-2026.xlsx');
  });

  it('keeps the export button out of the loading skeleton (PAYSUB-156 AC-03)', () => {
    mockLoadedSummary();
    vi.mocked(useBillingKySummary).mockReturnValue({
      data: undefined,
      isLoading: true,
      isError: false,
    } as unknown as UseQueryResult<DashboardKySummary>);
    render(<MemoryRouter><FeeInsightsPage /></MemoryRouter>);

    expect(screen.queryByRole('button', { name: 'Xuất Excel' })).not.toBeInTheDocument();
  });
});
