import type { IssuedDocType } from '../../../../issuing/types.js';
import type { UniformFileDocument } from '../export.js';
import type { UniformFileExpense } from '../journal.js';
import { doc, expense, line, shekels } from './books-fixtures.js';

/**
 * MUT-875: a generated year of documents for the golden test and the memory run: every type, many customers (some with the
 * same latest date, some walk-in, some abroad), repeated and distinct line texts (so the item catalog gets SKUs and goods in
 * and out), credit notes of invoices that are settled, open and in the history, and expenses on the same days.
 */
export interface GoldenRange {
  range: { from: string; to: string };
  documents: UniformFileDocument[];
  historyDocuments: UniformFileDocument[];
  originals: Map<string, { docType: IssuedDocType; number: number }>;
  settled: Set<string>;
  expenses: UniformFileExpense[];
  historyExpenses: UniformFileExpense[];
  categories: Map<string, string>;
  refunds: Map<string, { amountMinor: bigint; currency: string; method: 'CASH' | 'BANK' | 'CHEQUE' | 'CARD' | 'OTHER' }>;
}

const CUSTOMERS = Array.from({ length: 60 }, (_, i) => ({
  id: `c0${String(i).padStart(2, '0')}0000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  customer: i % 7 === 0 ? { name: `Client ${i} GmbH`, taxId: 'DE811569869', country: 'DE', address: `Strasse ${i}` } : { name: `לקוח ${i} בע"מ`, taxId: String(514713288 + i).padStart(9, '0'), address: `רחוב ${i}` },
}));
const TEXTS = ['ייעוץ טכני', 'פיתוח אפליקציה', 'استشارة', 'Hosting', 'תחזוקה חודשית', 'Design sprint', 'רישיון', 'Support hours'];

const dayOf = (year: number, n: number) => new Date(Date.UTC(year, 0, 1 + (n % 360))).toISOString().slice(0, 10);

/** `count` documents dated in 2026, `historyCount` in 2025, deterministic. */
export function goldenRange(count: number, historyCount = Math.floor(count / 3)): GoldenRange {
  const numbers: Record<IssuedDocType, number> = { PAYMENT_REQUEST: 0, TAX_INVOICE: 0, TAX_INVOICE_RECEIPT: 0, CREDIT_NOTE: 0, RECEIPT: 0, QUOTE: 0, DELIVERY_NOTE: 0 };
  const invoices: UniformFileDocument[] = [];
  const settled = new Set<string>();
  const refunds: GoldenRange['refunds'] = new Map();
  const make = (i: number, year: number): UniformFileDocument => {
    const types: IssuedDocType[] = ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'TAX_INVOICE', 'PAYMENT_REQUEST', 'CREDIT_NOTE', 'TAX_INVOICE_RECEIPT'];
    let docType = types[i % types.length]!;
    const original = docType === 'CREDIT_NOTE' ? invoices[(i * 7) % Math.max(invoices.length, 1)] : undefined;
    if (docType === 'CREDIT_NOTE' && !original) docType = 'TAX_INVOICE';
    numbers[docType] += 1;
    const customer = CUSTOMERS[(i * 13) % CUSTOMERS.length]!;
    const lines = Array.from({ length: 1 + (i % 3) }, (_, n) => ({
      ...line(`${TEXTS[(i + n) % TEXTS.length]}${i % 11 === 0 ? ` ${i}` : ''}`, 50 + ((i * 17 + n * 31) % 900)),
      kind: (i + n) % 4 === 0 ? ('GOODS' as const) : ('SERVICE' as const),
      quantityMilli: BigInt(1_000 + ((i + n) % 5) * 500),
    }));
    const base = doc(docType, numbers[docType], {
      documentDate: dayOf(year, i * 5),
      customerId: i % 19 === 0 ? null : customer.id,
      customer: i % 19 === 0 ? {} : customer.customer,
      lines,
      ...(original ? { originalId: original.id } : {}),
      ...(docType === 'CREDIT_NOTE' && i % 2 === 0 ? { refundId: `r${i}` } : {}),
      method: i % 3 === 0 ? 'CASH' : 'BANK',
      ...(i % 23 === 0 ? { discount: shekels(5) } : {}),
    });
    const made = { ...base, issuedAt: new Date(Date.UTC(year, 0, 1, 8, i % 60)) };
    if (docType === 'CREDIT_NOTE' && made.refundId) refunds.set(made.refundId, { amountMinor: shekels(10 + (i % 40)), currency: 'ILS', method: i % 2 ? 'BANK' : 'CASH' });
    if (docType === 'TAX_INVOICE') {
      invoices.push(made);
      if (i % 3 !== 1) settled.add(made.id);
    }
    return made;
  };
  const historyDocuments = Array.from({ length: historyCount }, (_, i) => make(i, 2025));
  const documents = Array.from({ length: count }, (_, i) => make(i + historyCount, 2026));
  const originals = new Map<string, { docType: IssuedDocType; number: number }>();
  const byId = new Map([...historyDocuments, ...documents].map((d) => [d.id, d]));
  // MUT-1926, changed on purpose: the history's credit notes name their originals too (until then the range's only, which pinned
  // the reversal of income an unsettled invoice never posted).
  for (const d of [...historyDocuments, ...documents]) if (d.docType === 'CREDIT_NOTE' && d.originalId) originals.set(d.originalId, { docType: byId.get(d.originalId)!.docType, number: byId.get(d.originalId)!.number });
  const categories = new Map([['11111111-0000-4000-8000-000000000001', 'תוכנה'], ['11111111-0000-4000-8000-000000000002', 'משרד']]);
  const expenseAt = (n: number, year: number) =>
    expense(`e${year}-${String(n).padStart(6, '0')}-0000-4000-8000-000000000000`, {
      occurredOn: dayOf(year, n * 3),
      categoryId: n % 3 === 0 ? null : [...categories.keys()][n % 2]!,
      ...(n % 5 === 0 ? { currency: 'USD' } : {}),
      createdAt: new Date(Date.UTC(year, 0, 1, 9, n % 60)),
    });
  return {
    range: { from: '2026-01-01', to: '2026-12-31' },
    documents,
    historyDocuments,
    originals,
    settled,
    expenses: Array.from({ length: Math.floor(count / 2) }, (_, n) => expenseAt(n, 2026)),
    historyExpenses: Array.from({ length: Math.floor(historyCount / 2) }, (_, n) => expenseAt(n, 2025)),
    categories,
    refunds,
  };
}
