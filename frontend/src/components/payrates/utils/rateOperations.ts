// Utility functions for rate operations like copying rates between positions
import type { PayrateStructure, DayType } from '../types';
import { formatFullCurrency } from '@/utils/formatters';

/**
 * Copy rates from one position to another
 */
export function copyRatesFromPosition(
  rates: PayrateStructure,
  fromPosition: string,
  toPosition: string
): PayrateStructure {
  if (fromPosition === toPosition) return rates;

  const newRates = { ...rates };
  newRates[toPosition] = { ...newRates[fromPosition] };
  return newRates;
}

// Mirrors backend domain.MaxPayratePerHour (10 triệu/giờ). The frontend must
// reject the same magnitudes the server does so the form can block bad input
// before a save round-trip (PAYSUB-51).
export const MAX_RATE_PER_HOUR = 10_000_000;

export const RATE_INPUT_ERRORS = {
  notPositive: 'Mức lương phải lớn hơn 0',
  notInteger: 'Mức lương phải là số nguyên',
  overCap: `Mức lương không được vượt quá ${formatFullCurrency(MAX_RATE_PER_HOUR)}/giờ`,
} as const;

export type RateInputResult =
  | { kind: 'valid'; value: number }
  | { kind: 'invalid'; error: string };

/**
 * Strict classifier for one typed rate cell (PAYSUB-51). Rejects every value
 * the server would reject — zero, negatives, non-integers and magnitudes over
 * MaxPayratePerHour — with a precise Vietnamese message instead of silently
 * stripping characters (the old parseVietnameseCurrency turned -1000 into
 * 1000 and "abc" into 0). Accepts plain digit strings and vi-VN grouped
 * pastes like "37.000".
 */
export function parseRateInput(raw: string): RateInputResult {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { kind: 'invalid', error: RATE_INPUT_ERRORS.notPositive };
  }
  const grouped = /^-?\d{1,3}(\.\d{3})+$/.test(trimmed);
  const plain = /^-?\d+$/.test(trimmed);
  if (!grouped && !plain) {
    return { kind: 'invalid', error: RATE_INPUT_ERRORS.notInteger };
  }
  const value = parseInt(trimmed.replace(/\./g, ''), 10);
  if (!Number.isFinite(value) || value <= 0) {
    return { kind: 'invalid', error: RATE_INPUT_ERRORS.notPositive };
  }
  if (value > MAX_RATE_PER_HOUR) {
    return { kind: 'invalid', error: RATE_INPUT_ERRORS.overCap };
  }
  return { kind: 'valid', value };
}

/**
 * Wire-format sanitizer: the backend (domain.PayrateConfiguration.Validate)
 * accepts positive leaves only, while the editor keeps 0 leaves as "no rate
 * for this cell" placeholders (see backfillCarriedForwardMatrix). Strip the
 * zero placeholders at the API boundary so carried-forward matrices still
 * save; anything else (negatives, non-numbers) is passed through so the
 * server rejects it loudly.
 */
export function sanitizePayrateForWire<T>(rates: T): T {
  const strip = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(strip);
    if (node !== null && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(node)) {
        out[key] = strip(value);
      }
      return out;
    }
    if (typeof node === 'number' && node === 0) return undefined;
    return node;
  };
  return strip(rates) as T; // shape-preserving round trip through unknown
}