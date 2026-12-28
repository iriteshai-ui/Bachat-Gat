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
