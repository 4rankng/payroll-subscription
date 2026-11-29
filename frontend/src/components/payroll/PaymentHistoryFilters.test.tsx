import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PaymentHistoryFilters } from './PaymentHistoryFilters';

// PAYSUB-129: the work-month filter must speak Vietnamese — the native
// <input type=month> rendered browser-locale labels ("November 2026").
describe('PaymentHistoryFilters month picker', () => {
  it('offers the Vietnamese T-tháng picker instead of the browser month input', () => {
    const { container } = render(
      <PaymentHistoryFilters
        filters={{}}
        onFiltersChange={vi.fn()}
        onClearFilters={vi.fn()}
        hasFilters={false}
      />,
    );

    expect(container.querySelector('input[type="month"]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Chọn tháng' })).toHaveTextContent(
      /^T\d{1,2}\/\d{4}$/,
    );
  });
});
