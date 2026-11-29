import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PaymentHistoryTable } from './PaymentHistoryTable';
import type { PaymentHistory } from '@/types/api/payroll.types';

function row(i: number): PaymentHistory {
  return {
    stt: i,
    employee_id: i,
    employee_name: `NV ${i}`,
    employee_cccd: '031',
    project_id: 1,
    project_name: 'PA',
    position: '',
    total_paid_amount: 1_000,
    paid_date: '2026-11-10',
    processed_at: '2026-11-10T20:00:00+07:00',
    actual_received_vnd: 1_000,
  };
}

const ledger = Array.from({ length: 120 }, (_, i) => row(i + 1));

describe('PaymentHistoryTable client-side pagination', () => {
  it('renders exactly the requested page of the full ledger (sliced once, not twice)', () => {
    render(
      <PaymentHistoryTable
        data={ledger}
        sorting={[]}
        pagination={{ page: 2, pageSize: 50, totalPages: 3, totalRecords: 120 }}
      />
    );

    expect(screen.getByText('NV 51')).toBeInTheDocument();
    expect(screen.getByText('NV 100')).toBeInTheDocument();
    expect(screen.queryByText('NV 50')).toBeNull();
    expect(screen.queryByText('NV 101')).toBeNull();
    expect(screen.queryByText('NV 1')).toBeNull();
  });

  it('reaches the final partial page of the ledger', () => {
    render(
      <PaymentHistoryTable
        data={ledger}
        sorting={[]}
        pagination={{ page: 3, pageSize: 50, totalPages: 3, totalRecords: 120 }}
      />
    );

    expect(screen.getByText('NV 101')).toBeInTheDocument();
    expect(screen.getByText('NV 120')).toBeInTheDocument();
    expect(screen.queryByText('NV 100')).toBeNull();
  });
});
