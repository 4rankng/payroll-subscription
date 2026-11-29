import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RateCell, RateCellErrorsContext } from './RateCell';
import { RATE_INPUT_ERRORS } from '../../utils/rateOperations';

const CELL_KEY = 'phổ thông|ngày thường|ca ngày';

function renderCell() {
  const onChange = vi.fn();
  const reportCellError = vi.fn();
  render(
    <RateCellErrorsContext.Provider value={reportCellError}>
      <RateCell
        position="phổ thông"
        dayType="ngày thường"
        hourType="ca ngày"
        rate={37000}
        onChange={onChange}
      />
    </RateCellErrorsContext.Provider>,
  );
  return { onChange, reportCellError };
}

function cellInput(): HTMLInputElement {
  return screen.getByRole('textbox', { name: 'Mức lương phổ thông, ngày thường, ca ngày' }) as HTMLInputElement;
}

// PAYSUB-51: every invalid value must be blocked on the form with a clear
// Vietnamese message while the old rate stays untouched.
describe('RateCell input gating', () => {
  it.each([
    ['-1000', RATE_INPUT_ERRORS.notPositive],
    ['0', RATE_INPUT_ERRORS.notPositive],
    ['abc', RATE_INPUT_ERRORS.notInteger],
    ['999999999999', RATE_INPUT_ERRORS.overCap],
  ])('rejects %s with "%s" and never commits it', (typed, message) => {
    const { onChange, reportCellError } = renderCell();
    fireEvent.change(cellInput(), { target: { value: typed } });

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(cellInput()).toHaveValue(typed);
    expect(onChange).not.toHaveBeenCalled();
    expect(reportCellError).toHaveBeenCalledWith(CELL_KEY, message);
  });

  it('commits a valid rate and reports the cell as clean', () => {
    const { onChange, reportCellError } = renderCell();
    fireEvent.change(cellInput(), { target: { value: '50000' } });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalledWith('phổ thông', 'ngày thường', 'ca ngày', '50000');
    expect(reportCellError).toHaveBeenCalledWith(CELL_KEY, null);
  });

  it('commits a vi-VN grouped paste as canonical digits', () => {
    const { onChange } = renderCell();
    fireEvent.change(cellInput(), { target: { value: '37.500' } });
    expect(onChange).toHaveBeenCalledWith('phổ thông', 'ngày thường', 'ca ngày', '37500');
  });

  it('discards a rejected draft on Escape and restores the old rate', () => {
    const { onChange, reportCellError } = renderCell();
    fireEvent.change(cellInput(), { target: { value: 'abc' } });
    fireEvent.keyDown(cellInput(), { key: 'Escape' });

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(cellInput()).toHaveValue('37.000');
    expect(onChange).not.toHaveBeenCalled();
    expect(reportCellError).toHaveBeenLastCalledWith(CELL_KEY, null);
  });

  // PAYSUB-106: committing each keystroke used to snap the display to the
  // grouped form mid-typing ("3700" → "3.700"), so the next digit read
  // "3.7000" and failed the grouped-integer regex. The typed digits must
  // stay on screen while focused; grouping happens on blur.
  it('keeps typed digits ungrouped mid-typing and groups only on blur', () => {
    const { onChange } = renderCell();
    const input = cellInput();

    fireEvent.change(input, { target: { value: '3700' } });
    expect(input).toHaveValue('3700');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: '37000' } });
    expect(input).toHaveValue('37000');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onChange).toHaveBeenLastCalledWith('phổ thông', 'ngày thường', 'ca ngày', '37000');

    fireEvent.blur(input);
    expect(input).toHaveValue('37.000');
  });
});
