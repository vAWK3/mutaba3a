import type { PaymentMethod } from '../../repositories/ports.js';
import { type DateWindow, readRowDate } from './dates.js';
import type { Reading } from './fields.js';
import { foldForMatch } from './normalize.js';
import type { Row } from './types.js';

/**
 * MUT-1792 (AC2): how the document says it was paid: the payments table's rows (`פרטי תשלומים`, then one row per payment:
 * a charge date, a masked card number, a method), or a card slip's row with a masked number and a card word. The method
 * (a card, cash, a transfer, a cheque), the card's last four digits and the charge date, each only when every payment
 * row that names it agrees (two cards, or a card and cash, say nothing). Only the last four digits are ever read, never a
 * longer number (they are never stored whole). Pure.
 */

const alt = (...words: string[]) => words.map((w) => foldForMatch(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|');
const word = (...words: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt(...words)})(?![\\p{L}])`, 'u');

/** The heading of a payments table. */
const PAYMENTS_HEADER = word('פרטי תשלומים', 'פרטי תשלום', 'אמצעי תשלום', 'אמצעי תשלומים', 'payment details', 'payments', 'تفاصيل الدفع', 'طريقة الدفع');
/** A payments table's rows are the few under its heading. */
const TABLE_ROWS = 6;

const METHODS: ReadonlyArray<[PaymentMethod, RegExp]> = [
  ['CARD', word('כרטיס אשראי', 'אשראי', 'ויזה', 'ישראכרט', 'מאסטרקארד', 'מאסטרקרד', 'דיינרס', 'אמריקן אקספרס', 'visa', 'mastercard', 'isracard', 'amex', 'diners', 'credit card', 'debit card', 'כרטיס', 'בכרטיס', 'بطاقة ائتمان', 'بطاقة الائتمان', 'بطاقة')],
  ['CHEQUE', word('שיק', "צ'ק", 'המחאה', 'cheque', 'check', 'شيك')],
  ['BANK', word('העברה בנקאית', 'העברה', 'bank transfer', 'wire transfer', 'تحويل بنكي', 'حوالة')],
  ['CASH', word('מזומן', 'מזומנים', 'cash', 'نقد', 'نقدا', 'نقدي')],
];

/** A card number masked down to its last four digits, the mask on either side (a right-to-left layer reverses them). */
const MASKED_TAIL = /(?<![\d*xX•·])(?:[*xX•·]{2,}\s?(\d{4})|(\d{4})\s?[*xX•·]{2,})(?![\d*xX•·])/u;

const RULE_TABLE = 0.9;
const RULE_SLIP = 0.8;

interface PaymentRow {
  row: Row;
  method: PaymentMethod | null;
  tail: string | null;
  rule: number;
}

function methodOf(row: Row): PaymentMethod | null {
  return METHODS.find(([, pattern]) => pattern.test(row.folded))?.[0] ?? null;
}

function tailOf(row: Row): string | null {
  const m = MASKED_TAIL.exec(row.text);
  return m ? (m[1] ?? m[2] ?? null) : null;
}

/** The payment rows: those under a payments heading that name a method, and any row with a masked card number and a card word. */
function paymentRows(rows: readonly Row[]): PaymentRow[] {
  const header = rows.findIndex((row) => PAYMENTS_HEADER.test(row.folded));
  const underHeader = new Set(header < 0 ? [] : rows.slice(header + 1, header + 1 + TABLE_ROWS));
  return rows.flatMap((row): PaymentRow[] => {
    const method = methodOf(row);
    const tail = tailOf(row);
    if (underHeader.has(row) && method) return [{ row, method, tail: method === 'CARD' ? tail : null, rule: RULE_TABLE }];
    if (method === 'CARD' && tail) return [{ row, method, tail, rule: RULE_SLIP }];
    return [];
  });
}

/** The one value every row that has one agrees on; none when they differ or no row has one. */
function agreed<T>(list: ReadonlyArray<{ value: T | null; rule: number; conf: number }>): Reading<T> | null {
  const present = list.filter((x): x is { value: T; rule: number; conf: number } => x.value !== null);
  if (present.length === 0 || new Set(present.map((x) => x.value)).size !== 1) return null;
  const top = present.reduce((a, x) => (x.rule * x.conf > a.rule * a.conf ? x : a));
  return { value: top.value, rule: top.rule, conf: top.conf };
}

export interface PaymentReading {
  method: Reading<PaymentMethod> | null;
  cardTail: Reading<string> | null;
  /** The charge date, as YYYY-MM-DD. */
  date: Reading<string> | null;
}

export function readPayment(rows: readonly Row[], window: DateWindow | null = null): PaymentReading {
  const payments = paymentRows(rows);
  if (payments.length === 0) return { method: null, cardTail: null, date: null };
  const dates = payments.map((p) => {
    const d = readRowDate(p.row, window);
    return { value: d?.iso ?? null, rule: d?.rule ?? 0, conf: d?.conf ?? 0 };
  });
  return {
    method: agreed(payments.map((p) => ({ value: p.method, rule: p.rule, conf: p.row.conf }))),
    // One payment can span rows (`סוג הכרטיס: ויזה`, `שולם בכרטיס: 1234****`): the tails the rows print must be one.
    cardTail: agreed(payments.map((p) => ({ value: p.tail, rule: p.rule, conf: p.row.conf }))),
    date: payments.every((p) => dates[payments.indexOf(p)]!.value !== null) ? agreed(dates) : null,
  };
}
