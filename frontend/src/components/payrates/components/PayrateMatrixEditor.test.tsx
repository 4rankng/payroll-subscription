import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PayrateMatrixEditor } from './PayrateMatrixEditor';
import type { PayrateStructure } from '../types';
import { RATE_INPUT_ERRORS } from '../utils/rateOperations';

const RATES: PayrateStructure = {
  'phổ thông': {
    'ngày thường': { 'ca ngày': 37000 },
  },
};

// PAYSUB-51: while any cell holds rejected input the page's save buttons are
// disabled through onValidityChange — the invalid value can never be saved.
describe('PayrateMatrixEditor save blocking', () => {
  it('reports invalid cells so saving can be blocked, then clears on fix', () => {
    const onChange = vi.fn();
    const onValidityChange = vi.fn();
    render(
      <PayrateMatrixEditor
        rates={RATES}
        onChange={onChange}
        onValidityChange={onValidityChange}
      />,
    );

    // The editor renders both the desktop grid and the stacked list — both
    // are live cells reporting to the same error channel; drive one of them.
    const input = screen.getAllByRole('textbox', {
      name: 'Mức lương phổ thông, ngày thường, ca ngày',
    })[0];
    fireEvent.change(input, { target: { value: '0' } });

    expect(onValidityChange).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole('alert')).toHaveTextContent(RATE_INPUT_ERRORS.notPositive);
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '50000' } });

    expect(onValidityChange).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalled();
  });
});
