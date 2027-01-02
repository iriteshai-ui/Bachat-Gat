// ============================================================
// Exact Monetary Arithmetic Utility (Integer Paise)
// Never uses floating-point arithmetic for ledger calculations.
// 1 INR (₹) = 100 paise
// ============================================================

import type { Language } from './types';

export function toPaise(rupees: number | string): number {
  const cleaned = typeof rupees === 'string' ? rupees.replace(/[^0-9.-]/g, '') : String(rupees);
  if (!cleaned || cleaned === '-') return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 100);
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

export function mulPercentPaise(amountPaise: number, percent: number): number {
  // Multiply using basis points (percent * 100) to keep math integer-stable
  const basisPoints = Math.round(percent * 100);
  return Math.round((Math.round(amountPaise) * basisPoints) / 10000);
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
  if (value === null) return `${label} must be a valid number.`;
  if (value <= 0) return `${label} must be greater than zero.`;
  return null;
}

export function validateNonNegativeAmount(raw: string | number, label: string): string | null {
  const value = parseNumericInput(raw);
  if (value === null) return `${label} must be a valid number.`;
  if (value < 0) return `${label} cannot be negative.`;
  return null;
}

export function validatePercentRange(
  raw: string | number,
  label: string,
  min: number,
  max: number
): string | null {
  const value = parseNumericInput(raw);
  if (value === null) return `${label} must be a valid number.`;
  if (value < min || value > max) return `${label} must be between ${min}% and ${max}%.`;
  return null;
}

/** Tenure in whole months, 1..360. */
export function validateTenureMonths(raw: string | number): string | null {
  const value = parseNumericInput(raw);
  if (value === null || !Number.isInteger(value) || value <= 0) {
    return 'Tenure must be a whole number of months greater than zero.';
  }
  if (value > 360) return 'Tenure cannot exceed 360 months.';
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
