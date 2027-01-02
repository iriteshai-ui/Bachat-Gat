import i18n from '../i18n';
// ============================================================
// Exact Monetary Arithmetic Utility (Integer Paise)
// Never uses floating-point arithmetic for ledger calculations.
// 1 INR (₹) = 100 paise
// ============================================================

import type { Language } from './types';

/**
 * Decimal-safe rupees -> paise parse, rounding half-up (on magnitude)
 * at the paise boundary: '1.005' -> 101, '1.004' -> 100, '2.675' -> 268.
 * The value is parsed from its decimal string form, never via float
 * multiplication (1.005 * 100 is 100.49999... in IEEE-754).
 *
 * Strict: returns null for anything that is not a plain decimal
 * number — 'abc123', '12a', '1,000', '', '1.2.3', NaN and Infinity
 * are all rejected instead of being silently coerced. An optional
 * leading '₹' and surrounding whitespace are accepted.
 */
export function parseRupeesToPaise(raw: string | number): number | null {
  let text: string;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    // Shortest round-trip repr: String(1.005) === '1.005', so the
    // decimal the caller typed is what gets rounded, not the float.
    text = String(raw);
    if (/[eE]/.test(text)) {
      // Exponent form only for very large/small magnitudes; expand
      // small values, reject absurd ones rather than guessing.
      if (Math.abs(raw) >= 1e15) return null;
      text = raw.toFixed(10).replace(/\.?0+$/, '');
    }
  } else {
    text = raw.trim().replace(/^₹\s*/, '');
  }
  const m = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(text);
  if (!m || (m[2] === '' && !m[3])) return null;
  const sign = m[1] === '-' ? -1 : 1;
  const intPart = m[2] === '' ? 0n : BigInt(m[2]);
  const frac = m[3] ?? '';
  const paiseFrac = BigInt((frac + '00').slice(0, 2));
  // Third decimal digit >= 5 means the remainder is at least half a
  // paise (0.005 rupee), so round the magnitude up.
  const roundUp = frac.length > 2 && frac[2] >= '5' ? 1n : 0n;
  const total = intPart * 100n + paiseFrac + roundUp;
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return sign * Number(total);
}

/**
 * Rupees -> paise for already-validated values. Invalid input yields
 * 0 (never a silently salvaged number like 'abc123' -> ₹123); form
 * code that must reject bad input should use parseRupeesToPaise or
 * the validate* helpers and surface an error.
 */
export function toPaise(rupees: number | string): number {
  return parseRupeesToPaise(rupees) ?? 0;
}

export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

export function addPaise(...values: number[]): number {
  return values.reduce((acc, v) => acc + Math.round(v), 0);
}

export function subPaise(a: number, b: number): number {
  return Math.round(a) - Math.round(b);
}

/**
 * Percent -> basis points (1% = 100bp), decimal-safe round half-up:
 * 2.675% -> 268bp (float 2.675 * 100 is 267.49999...). Non-finite
 * input yields 0; callers validate the percent range separately.
 */
export function percentToBasisPoints(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  // parseRupeesToPaise is exactly "decimal x 100, half-up".
  return parseRupeesToPaise(percent) ?? 0;
}

export function mulPercentPaise(amountPaise: number, percent: number): number {
  // Integer basis-point math with half-up (magnitude) rounding:
  // amount * bp / 10000, computed in BigInt so large ledgers do not
  // lose paise to float multiplication.
  const basisPoints = percentToBasisPoints(percent);
  const amount = BigInt(Math.round(amountPaise));
  const numerator = amount * BigInt(basisPoints);
  const denominator = 10000n;
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  const rounded =
    absRemainder * 2n >= denominator
      ? quotient + (numerator < 0n ? -1n : 1n)
      : quotient;
  return Number(rounded);
}

export function formatCurrency(paise: number, lang: Language = 'en', showDecimals = false): string {
  const value = fromPaise(paise);
  const locale = lang === 'mr' ? 'mr-IN' : 'en-IN';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(value);
}

export function formatCurrencyCompact(paise: number, lang: Language = 'en'): string {
  const rupees = fromPaise(paise);
  if (Math.abs(rupees) >= 10000000) {
    return `₹${(rupees / 10000000).toFixed(2)} ${lang === 'mr' ? 'को' : 'Cr'}`;
  }
  if (Math.abs(rupees) >= 100000) {
    return `₹${(rupees / 100000).toFixed(2)} ${lang === 'mr' ? 'ल' : 'L'}`;
  }
  if (Math.abs(rupees) >= 1000) {
    return `₹${(rupees / 1000).toFixed(1)}k`;
  }
  return formatCurrency(paise, lang);
}

export function formatDate(isoDate: string, lang: Language = 'en'): string {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN' : 'en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDateTime(isoDate: string, lang: Language = 'en'): string {
  if (!isoDate) return '—';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat(lang === 'mr' ? 'mr-IN' : 'en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export const FY_MONTHS = [
  { month: 4, labelEn: 'Apr', labelMr: 'एप्रि' },
  { month: 5, labelEn: 'May', labelMr: 'मे' },
  { month: 6, labelEn: 'Jun', labelMr: 'जून' },
  { month: 7, labelEn: 'Jul', labelMr: 'जुलै' },
  { month: 8, labelEn: 'Aug', labelMr: 'ऑग' },
  { month: 9, labelEn: 'Sep', labelMr: 'सप्टें' },
  { month: 10, labelEn: 'Oct', labelMr: 'ऑक्टो' },
  { month: 11, labelEn: 'Nov', labelMr: 'नोव्हें' },
  { month: 12, labelEn: 'Dec', labelMr: 'डिसें' },
  { month: 1, labelEn: 'Jan', labelMr: 'जाने' },
  { month: 2, labelEn: 'Feb', labelMr: 'फेब्रु' },
  { month: 3, labelEn: 'Mar', labelMr: 'मार्च' },
];

export function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// ============================================================
// Input validation helpers (shared by master / money forms)
// Every helper returns an error message string, or null when
// valid, so callers can surface it via a visible error toast
// instead of silently ignoring the submit.
// ============================================================

/** Strict numeric parse: rejects '', 'abc', '1,00,000', NaN, Infinity. */
export function parseNumericInput(raw: string | number): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const trimmed = raw.trim();
  if (!trimmed || !/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

export function validatePositiveAmount(raw: string | number, label: string): string | null {
  const value = parseNumericInput(raw);
  if (value === null) return i18n.t('ui.mustBeValidNumber', { label });
  if (value <= 0) return i18n.t('ui.mustBeGreaterThanZero', { label });
  return null;
}

export function validateNonNegativeAmount(raw: string | number, label: string): string | null {
  const value = parseNumericInput(raw);
  if (value === null) return i18n.t('ui.mustBeValidNumber', { label });
  if (value < 0) return i18n.t('ui.cannotBeNegative', { label });
  return null;
}

export function validatePercentRange(
  raw: string | number,
  label: string,
  min: number,
  max: number
): string | null {
  const value = parseNumericInput(raw);
  if (value === null) return i18n.t('ui.mustBeValidNumber', { label });
  if (value < min || value > max) return i18n.t('ui.mustBeBetweenPercent', { label, min, max });
  return null;
}

/** Tenure in whole months, 1..360. */
export function validateTenureMonths(raw: string | number): string | null {
  const value = parseNumericInput(raw);
  if (value === null || !Number.isInteger(value) || value <= 0) {
    return i18n.t('ui.tenureWholeMonths');
  }
  if (value > 360) return i18n.t('ui.tenureMax360');
  return null;
}

/** Strip spaces/dashes and an optional +91 / 0 prefix, leaving the 10-digit mobile. */
export function normalizeMobile(raw: string): string {
  let digits = raw.replace(/[\s-]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (/^91\d{10}$/.test(digits)) digits = digits.slice(2);
  else if (/^0\d{10}$/.test(digits)) digits = digits.slice(1);
  return digits;
}

export function isValidMobile(raw: string): boolean {
  return /^\d{10}$/.test(normalizeMobile(raw));
}

export function isValidPinCode(raw: string): boolean {
  return /^\d{6}$/.test(raw.trim());
}

export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export function isValidIfsc(raw: string): boolean {
  return IFSC_PATTERN.test(raw.trim().toUpperCase());
}

export function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());
}

/** Mask a bank account number for lists/exports, keeping only the last 4 digits. */
export function maskAccountNumber(accountNumber: string | null | undefined): string {
  const raw = (accountNumber || '').replace(/[\s-]/g, '');
  if (!raw) return '';
  if (raw.length <= 4) return '••••';
  return `••••${raw.slice(-4)}`;
}

/**
 * Split totalPaise across weights so the parts sum EXACTLY to the total
 * (largest-remainder method, integer paise). Zero/negative weights get
 * nothing; if every weight is zero the split is equal.
 */
export function allocateByLargestRemainder(totalPaise: number, weights: number[]): number[] {
  const total = Math.round(totalPaise);
  if (weights.length === 0) return [];
  const clean = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const weightSum = clean.reduce((a, b) => a + b, 0);
  const effective = weightSum > 0 ? clean : weights.map(() => 1);
  const effectiveSum = effective.reduce((a, b) => a + b, 0);
  const exact = effective.map((w) => (total * w) / effectiveSum);
  const parts = exact.map((v) => Math.floor(v));
  let remainder = total - parts.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, i) => ({ frac: v - Math.floor(v), i }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; remainder > 0 && order.length > 0; k += 1) {
    parts[order[k % order.length].i] += 1;
    remainder -= 1;
  }
  return parts;
}

/**
 * FY month + financial year (Apr–Mar) derived from an entry date,
 * e.g. '2027-01-02' -> { month: 1, financialYear: '2026-27' }.
 */
export function fyMonthFromDate(isoDate: string): { month: number; financialYear: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate || '');
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  const startYear = month >= 4 ? year : year - 1;
  return {
    month,
    financialYear: `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`,
  };
}
