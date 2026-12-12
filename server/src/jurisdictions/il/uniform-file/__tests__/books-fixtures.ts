import { composeDocument, type ComposeLineInput } from '../../../../issuing/compose.js';
import type { IssuedDocType } from '../../../../issuing/types.js';
import { IL_PACK } from '../../index.js';
import type { UniformFileDocument } from '../export.js';
import type { UniformFileExpense } from '../journal.js';

/** MUT-1156: documents and expenses for the journal and the file's tests. */

export const shekels = (n: number): bigint => BigInt(Math.round(n * 100));
export const CUSTOMER = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
export const CUSTOMER_KEY = 'a1b2c3d4e5f64a7';
let seq = 0;

export const line = (description: string, price = 100, vatExempt = false, quantityMilli = 1_000n): ComposeLineInput => ({ description, kind: 'SERVICE', quantityMilli, unitPriceMinor: shekels(price), discountMinor: 0n, vatExempt });

export function doc(docType: IssuedDocType, number: number, over: Omit<Partial<UniformFileDocument>, 'lines'> & { lines?: ComposeLineInput[]; discount?: bigint; method?: 'CASH' | 'BANK' } = {}): UniformFileDocument {
  const composed = composeDocument({
    pack: IL_PACK,
    docType,
    currency: 'ILS',
    documentDate: over.documentDate ?? '2026-03-10',
    dealerType: 'COMPANY',
    documentDiscountMinor: over.discount ?? 0n,
    pricesIncludeVat: false,
    lines: over.lines ?? [line('ייעוץ', 500, false, 2_000n)],
  });
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    docType,
    number,
    documentDate: over.documentDate ?? '2026-03-10',
    issuedAt: new Date('2026-03-10T08:05:00Z'),
    subtotalMinor: composed.subtotalMinor,
    discountMinor: composed.discountMinor,
    netMinor: composed.netMinor,
    vatRateBasisPoints: composed.vatRateBasisPoints,
    vatMinor: composed.vatMinor,
    grossMinor: composed.grossMinor,
    customerId: over.customerId === undefined ? CUSTOMER : over.customerId,
    customer: over.customer ?? { name: 'שירותי ענן בע"מ', taxId: '514713288' },
    originalId: over.originalId ?? null,
    refundId: over.refundId ?? null,
    paymentDetails: over.paymentDetails ?? (docType === 'TAX_INVOICE_RECEIPT' || docType === 'RECEIPT' ? { method: over.method ?? 'BANK', reference: null, receivedOn: over.documentDate ?? '2026-03-10' } : null),
    paymentLines: over.paymentLines ?? [],
    paymentId: null,
    lines: composed.lines.map((l) => ({ index: l.index, description: l.description, kind: l.kind, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, netMinor: l.netMinor, pricesIncludeVat: l.pricesIncludeVat, vatRateBasisPoints: l.vatRateBasisPoints, vatMinor: l.vatMinor })),
  };
}

export const expense = (id: string, over: Partial<UniformFileExpense> = {}): UniformFileExpense => ({
  id, occurredOn: '2026-03-11', amountMinor: shekels(118), currency: 'ILS', title: null, vendor: 'ספק', categoryId: null, netMinor: shekels(100), vatMinor: shekels(18), createdAt: new Date('2026-03-11T09:00:00Z'), ...over,
});

