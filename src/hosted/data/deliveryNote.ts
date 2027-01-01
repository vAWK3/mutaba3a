import type { IssuedDocument, TypeSuggestion } from '../api/client';
import { priceDecimalsOf, validPrice } from './documentCurrency';

/**
 * MUT-2171 (epic MUT-2133, ADR-639, Basel's pick C): the delivery note's form and reading helpers. The server decides
 * which notes exist, what is prefilled and what the numbers are; this file only shapes lines and sums quantities.
 */

/** The unit field's seeds (the profile's recent units follow); the person may type any other, up to this many characters. */
export const UNIT_MAX = 20;

export interface NoteLine {
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
}

type Prefill = NonNullable<TypeSuggestion['prefill']>;

/** The lines the customer's last note starts a new one with (quantities to check, never issued unread). */
export const linesFromPrefill = (prefill: Prefill): NoteLine[] =>
  prefill.lines.map((l) => ({ description: l.description, quantity: l.quantity, unit: l.unit ?? '', unitPrice: l.unitPrice ?? '' }));

/** Quantity as the person typed it, shown without trailing zeros ("486.500" reads 486.5). */
export const shownQuantity = (quantity: string): string => (quantity.includes('.') ? quantity.replace(/0+$/, '').replace(/\.$/, '') : quantity);

/** thousandths, exact: quantities have at most 3 decimals. */
const thousandths = (quantity: string): bigint => {
  const [whole = '0', fraction = ''] = quantity.trim().split('.');
  return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, '0').slice(0, 3));
};
const fromThousandths = (value: bigint): string => {
  const whole = value / 1000n;
  const fraction = (value % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : `${whole}`;
};

export interface UnitTotal {
  /** The unit as typed (trimmed); empty for a line with none. */
  unit: string;
  quantity: string;
  lines: number;
}

/**
 * Quantities per unit as typed (exact text after trimming), the most used unit first, at most `limit` units; never mixed
 * across units and never money (MUT-2133 ux-refined §2.7).
 */
export function quantitiesByUnit(lines: readonly { quantity: string; unit?: string | null }[], limit = 3): UnitTotal[] {
  const totals = new Map<string, { sum: bigint; lines: number }>();
  for (const line of lines) {
    const unit = (line.unit ?? '').trim();
    const row = totals.get(unit) ?? { sum: 0n, lines: 0 };
    totals.set(unit, { sum: row.sum + thousandths(line.quantity), lines: row.lines + 1 });
  }
  return [...totals.entries()]
    .sort((a, b) => b[1].lines - a[1].lines || (b[1].sum > a[1].sum ? 1 : b[1].sum < a[1].sum ? -1 : 0))
    .slice(0, limit)
    .map(([unit, row]) => ({ unit, quantity: fromThousandths(row.sum), lines: row.lines }));
}

/** `12 head · 486.5 kg`, units as typed; a line with no unit reads its number alone. */
export const quantitySummary = (lines: readonly { quantity: string; unit?: string | null }[], limit = 3): string =>
  quantitiesByUnit(lines, limit)
    .map((u) => (u.unit ? `${shownQuantity(u.quantity)} ${u.unit}` : shownQuantity(u.quantity)))
    .join(' · ');

const HEAD_UNIT = /^(head|رأس|راس|ראש)$/i;
const WEIGHT_UNIT = /^(kg|kgs|ton|tons|كغم|كجم|كيلو|طن|ק״ג|ק"ג|קג|טון)$/i;

/** The event's `unit_kind` bucket for the units typed: head, weight, other, mixed (several kinds) or none. Never the text. */
export function unitKind(units: readonly string[]): 'head' | 'weight' | 'other' | 'mixed' | 'none' {
  const kinds = new Set(units.map((u) => u.trim()).filter(Boolean).map((u) => (HEAD_UNIT.test(u) ? 'head' : WEIGHT_UNIT.test(u) ? 'weight' : 'other')));
  if (kinds.size === 0) return 'none';
  return kinds.size > 1 ? 'mixed' : ([...kinds][0] as 'head' | 'weight' | 'other');
}

type Note = Pick<IssuedDocument, 'docType' | 'documentDate' | 'lines'> & { deliveryNote: IssuedDocument['deliveryNote'] };

/** The month line's numbers: this calendar month's standing notes (not cancelled), as the month's `YYYY-MM` prefix says. */
export function monthOf(notes: readonly Note[], month: string): { count: number; units: UnitTotal[] } {
  const live = notes.filter((n) => n.docType === 'DELIVERY_NOTE' && n.deliveryNote?.status !== 'CANCELLED' && n.documentDate.startsWith(month));
  return { count: live.length, units: quantitiesByUnit(live.flatMap((n) => n.lines)) };
}

/** HH:mm (24-hour) from a date, in the given time zone. */
export function clockIn(zone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `${get('hour')}:${get('minute')}`;
}

export const EXIT_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/* The form's checks and sums (MUT-2171): decimal strings, exact, no floats. */
const QUANTITY = /^\d{1,9}(\.\d{1,3})?$/;
export const positiveNoteQuantity = (q: string) => QUANTITY.test(q.trim()) && /[1-9]/.test(q);
export const validNotePrice = (p: string, currency: string) => validPrice(p, currency);

/** `0905` or `9:5` typed becomes `09:05` as far as it goes; never more than five characters. */
export function maskClock(typed: string): string {
  const digits = typed.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
}


/** Minor units as a decimal string with `digits` decimals. */
const fromMinor = (minor: bigint, digits: number): string => {
  const unit = 10n ** BigInt(digits);
  return `${minor / unit}.${(minor % unit).toString().padStart(digits, '0')}`;
};

/** quantity × price, half up to the currency's minor unit (two decimals, three for JOD and KWD; MUT-2821). */
export function lineAmount(line: Pick<NoteLine, 'quantity' | 'unitPrice'>, currency: string): string {
  const digits = priceDecimalsOf(currency);
  const [pw = '0', pf = ''] = line.unitPrice.trim().split('.');
  const price = BigInt(pw) * 10n ** BigInt(digits) + BigInt(pf.padEnd(digits, '0').slice(0, digits));
  return fromMinor((thousandths(line.quantity) * price + 500n) / 1000n, digits);
}

/** The sum of the lines' amounts in the currency's decimals; null while any line is not yet a quantity and a price. */
export function notesTotal(lines: readonly NoteLine[], currency: string): string | null {
  let minor = 0n;
  for (const line of lines) {
    if (!positiveNoteQuantity(line.quantity) || !validNotePrice(line.unitPrice, currency)) return null;
    minor += BigInt(lineAmount(line, currency).replace('.', ''));
  }
  return fromMinor(minor, priceDecimalsOf(currency));
}
