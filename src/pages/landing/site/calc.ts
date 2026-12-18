/**
 * MUT-2020: the website's two calculators, as pure functions (no Date.now, no locale), so the prerender, the page
 * and the tests agree. Money is in agorot (integers); dates are YYYY-MM-DD.
 */

/** Israel's VAT rate since 1 January 2025 (18%), as a fraction numerator over 100. */
export const VAT_PERCENT = 18;

export type VatMode = 'ex' | 'inc';

export interface VatResult {
  /** Before VAT, in agorot. */
  net: number;
  vat: number;
  /** Including VAT, in agorot. */
  gross: number;
}

/** `amount` in agorot, read as before VAT (`ex`) or including VAT (`inc`). Null for a missing, negative or non-finite amount. */
export function vatOf(amount: number, mode: VatMode): VatResult | null {
  if (!Number.isFinite(amount) || amount < 0) return null;
  const cents = Math.round(amount);
  if (mode === 'ex') {
    const vat = Math.round((cents * VAT_PERCENT) / 100);
    return { net: cents, vat, gross: cents + vat };
  }
  const net = Math.round((cents * 100) / (100 + VAT_PERCENT));
  return { net, vat: cents - net, gross: cents };
}

/** A decimal string ("1,000.50", "1000.5") as agorot, or null when it is not a non-negative number. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[\s,٬]/g, '').replace('٫', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

export type DueBase = 'eom' | 'invoice';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The real calendar date `iso` names, or null (so 2027-02-30 is refused, never rolled over). */
function parseDate(iso: string): Date | null {
  const match = DATE.exec(iso);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  const same = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return same ? date : null;
}

const isoOf = (date: Date) => date.toISOString().slice(0, 10);

export interface DueResult {
  /** Where the count starts: the invoice date, or the last day of its month. */
  from: string;
  due: string;
  /** 0 = Sunday. */
  weekday: number;
}

/** End of month + `days` (שוטף+, جاري+) or `days` from the invoice date. Null for an invalid date or days outside 0 to 365. */
export function dueDateOf(invoiceDate: string, days: number, base: DueBase): DueResult | null {
  const date = parseDate(invoiceDate);
  if (!date || !Number.isInteger(days) || days < 0 || days > 365) return null;
  const from = base === 'eom' ? new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)) : date;
  const due = new Date(from.getTime() + days * 86_400_000);
  return { from: isoOf(from), due: isoOf(due), weekday: due.getUTCDay() };
}
