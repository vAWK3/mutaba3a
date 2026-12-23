import type { PaymentMethod } from '../repositories/ports.js';
import type { IssuedDocType } from './types.js';

/**
 * MUT-1274: the day close's figures, pure. A close covers every 320, 400 and 330 numbered since the previous close, by
 * number and never by date: a document dated earlier but issued after a close lands in the next one, as on a register.
 */

export const DAY_CLOSE_DOC_TYPES = ['TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE'] as const satisfies readonly IssuedDocType[];
export type DayCloseDocType = (typeof DAY_CLOSE_DOC_TYPES)[number];
export const DAY_CLOSE_METHODS = ['CASH', 'BANK', 'CARD', 'CHEQUE', 'OTHER'] as const satisfies readonly PaymentMethod[];

export interface DayCloseRange {
  from: number | null;
  /** The last number any close has covered; the next close starts after it. */
  to: number | null;
  count: number;
}
export type DayCloseRanges = Record<DayCloseDocType, DayCloseRange>;
export type ByMethod = Record<PaymentMethod, bigint>;

export interface DayCloseTotals {
  currency: string;
  /** Invoice-receipts and receipts. */
  count: number;
  grossMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  byMethod: ByMethod;
  creditNotes: { count: number; grossMinor: bigint };
  refunds: ByMethod;
}

export interface DayCloseDocument {
  docType: DayCloseDocType;
  number: number;
  currency: string;
  grossMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  /** How the money came in (320, 400). */
  payments: ReadonlyArray<{ method: PaymentMethod; amountMinor: bigint }>;
  /** What a credit note gave back. */
  refund: { method: PaymentMethod; amountMinor: bigint } | null;
}

export interface DayCloseCash {
  currency: string;
  openingFloatMinor: bigint | null;
}

export interface DayCloseFigures {
  ranges: DayCloseRanges;
  totals: DayCloseTotals[];
  expectedCashMinor: bigint;
}

/** The numbers a close takes per type: after the previous close's last, below the counter's next. */
export function dayCloseWindow(previous: DayCloseRanges | null, next: Partial<Record<DayCloseDocType, number>>): Array<{ docType: DayCloseDocType; after: number; before: number }> {
  return DAY_CLOSE_DOC_TYPES.map((docType) => ({ docType, after: previous?.[docType].to ?? 0, before: next[docType] ?? 0 }));
}

const noMethods = (): ByMethod => ({ CASH: 0n, BANK: 0n, CARD: 0n, CHEQUE: 0n, OTHER: 0n });

export function dayCloseFigures(previous: DayCloseRanges | null, documents: readonly DayCloseDocument[], cash: DayCloseCash): DayCloseFigures {
  const ranges = Object.fromEntries(
    DAY_CLOSE_DOC_TYPES.map((docType) => {
      const numbers = documents.filter((d) => d.docType === docType).map((d) => d.number);
      const range: DayCloseRange = numbers.length
        ? { from: Math.min(...numbers), to: Math.max(...numbers), count: numbers.length }
        : { from: null, to: previous?.[docType].to ?? null, count: 0 };
      return [docType, range];
    }),
  ) as DayCloseRanges;
  const byCurrency = new Map<string, DayCloseTotals>();
  for (const d of documents) {
    const t = byCurrency.get(d.currency) ?? { currency: d.currency, count: 0, grossMinor: 0n, netMinor: 0n, vatMinor: 0n, byMethod: noMethods(), creditNotes: { count: 0, grossMinor: 0n }, refunds: noMethods() };
    byCurrency.set(d.currency, t);
    if (d.docType === 'CREDIT_NOTE') {
      t.creditNotes.count += 1;
      t.creditNotes.grossMinor += d.grossMinor;
      if (d.refund) t.refunds[d.refund.method] += d.refund.amountMinor;
    } else {
      t.count += 1;
      t.grossMinor += d.grossMinor;
      t.netMinor += d.netMinor;
      t.vatMinor += d.vatMinor;
      for (const p of d.payments) t.byMethod[p.method] += p.amountMinor;
    }
  }
  const totals = [...byCurrency.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1));
  const own = byCurrency.get(cash.currency);
  return { ranges, totals, expectedCashMinor: (cash.openingFloatMinor ?? 0n) + (own?.byMethod.CASH ?? 0n) - (own?.refunds.CASH ?? 0n) };
}
