import { describe, it, expect } from 'vitest';
import { parseRateInput, sanitizePayrateForWire, RATE_INPUT_ERRORS, MAX_RATE_PER_HOUR } from './rateOperations';

// PAYSUB-51: the form must reject exactly what the server rejects — zero,
// negatives, non-integers and absurd magnitudes — with Vietnamese messages.
describe('parseRateInput', () => {
  it('rejects negative input with the positivity message', () => {
    const result = parseRateInput('-1000');
    expect(result).toEqual({ kind: 'invalid', error: RATE_INPUT_ERRORS.notPositive });
  });

  it('rejects zero with the positivity message', () => {
    expect(parseRateInput('0')).toEqual({ kind: 'invalid', error: RATE_INPUT_ERRORS.notPositive });
  });

  it('rejects empty input with the positivity message', () => {
    expect(parseRateInput('')).toEqual({ kind: 'invalid', error: RATE_INPUT_ERRORS.notPositive });
  });

  it('rejects non-numeric input instead of stripping it to zero', () => {
    expect(parseRateInput('abc')).toEqual({ kind: 'invalid', error: RATE_INPUT_ERRORS.notInteger });
  });

  it('rejects decimals instead of silently changing their meaning', () => {
    expect(parseRateInput('3.5')).toEqual({ kind: 'invalid', error: RATE_INPUT_ERRORS.notInteger });
  });

  it('rejects magnitudes over the cap with the cap message', () => {
    expect(parseRateInput('999999999999')).toEqual({ kind: 'invalid', error: RATE_INPUT_ERRORS.overCap });
  });

  it('accepts plain digits up to the cap', () => {
    expect(parseRateInput('37000')).toEqual({ kind: 'valid', value: 37000 });
    expect(parseRateInput(String(MAX_RATE_PER_HOUR))).toEqual({ kind: 'valid', value: MAX_RATE_PER_HOUR });
  });

  it('accepts vi-VN grouped pastes', () => {
    expect(parseRateInput('37.000')).toEqual({ kind: 'valid', value: 37000 });
    expect(parseRateInput('10.000.000')).toEqual({ kind: 'valid', value: MAX_RATE_PER_HOUR });
  });

  it('rejects one over the cap even when grouped', () => {
    expect(parseRateInput('10.000.001')).toEqual({ kind: 'invalid', error: RATE_INPUT_ERRORS.overCap });
  });
});

describe('sanitizePayrateForWire', () => {
  it('strips zero placeholder leaves the server would reject', () => {
    const input = { 'phổ thông': { 'ngày thường': { 'ca ngày': 0, 'ca đêm': 39000 } } };
    expect(sanitizePayrateForWire(input)).toEqual({ 'phổ thông': { 'ngày thường': { 'ca đêm': 39000 } } });
  });

  it('keeps negative and positive values untouched so the server judges them', () => {
    const input = { a: { b: { c: -5, d: 500 } } };
    expect(sanitizePayrateForWire(input)).toEqual({ a: { b: { c: -5, d: 500 } } });
  });

  it('preserves shape when nothing is stripped', () => {
    const input = { a: { 'ngày thường': { 'ca ngày': 30000 } } };
    expect(sanitizePayrateForWire(input)).toEqual(input);
  });
});
