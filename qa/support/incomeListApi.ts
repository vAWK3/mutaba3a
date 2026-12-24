/**
 * MUT-2539: `GET /v1/income/amounts?list=full` in miniature, as server/src/income/income-list.ts and income-totals.ts answer it:
 * credit notes under their invoice, delivery notes no invoice bills yet, another program's invoices, what was written off, and
 * the totals over the whole list. Quotes and receipts are never rows.
 */
type Doc = Record<string, unknown> & { id: string; docType: string; documentDate: string; gross: string; currency: string };
export interface IncomeEntrySeed {
  source: 'owed' | 'received'; id: string; number: string; title: string | null; customerId: string | null; client: string | null; date: string; dueDate: string | null; overdue: boolean;
  amount: string; left: string; currency: string; state: 'TO_COLLECT' | 'PARTLY_COLLECTED' | 'COLLECTED' | 'WRITTEN_OFF'; mark: 'TO_ISSUE' | 'TO_ATTACH' | 'WITHOUT_DOCUMENT' | 'ISSUED_ELSEWHERE';
  external?: { number: string; documentDate: string; docType: string | null };
  writtenOff?: { receivableId: string; amount: string; on: string | null; reason: string | null };
}
interface Row { date: string; state: 'unpaid' | 'paid' | 'to-issue' | 'written-off' | 'other'; late: boolean; docType: string | null; external: boolean; customerId: string | null; currency: string; words: string; notSent: boolean; amount: number; left: number; item: unknown }

const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
const money = (n: number) => (n / 100).toFixed(2);
const ROWS = new Set(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'PAYMENT_REQUEST', 'DELIVERY_NOTE']);

function rowsOf(docs: readonly Doc[], entries: readonly IncomeEntrySeed[]): Row[] {
  const fromDocs = docs.filter((d) => ROWS.has(d.docType)).map((d): Row => {
    const note = d.docType === 'DELIVERY_NOTE';
    const billed = note && docs.some((x) => x.docType !== 'CREDIT_NOTE' && x.originalId === d.id);
    const creditNotes = docs.filter((x) => x.docType === 'CREDIT_NOTE' && x.originalId === d.id).map((x) => ({ id: x.id, number: x.number, displayNumber: String(x.displayNumber ?? x.number), documentDate: x.documentDate, amount: x.gross }));
    const marked = note && (d.deliveryNote as { notForInvoice?: boolean } | undefined)?.notForInvoice === true;
    const state = note ? (billed || marked ? 'other' : 'to-issue') : d.settlement === 'PAID' ? 'paid' : d.settlement === 'OPEN' || d.settlement === 'PARTLY_PAID' ? 'unpaid' : 'other';
    return {
      date: d.documentDate, state, late: d.overdue === true, docType: d.docType, external: false, customerId: (d.customerId as string | null) ?? null, currency: d.currency,
      words: `${String(d.displayNumber ?? d.number)} ${(d.customer as { name?: string } | undefined)?.name ?? ''}`.toLowerCase(), notSent: (d.delivery as { state?: string } | undefined)?.state === 'NOT_SENT',
      amount: cents(d.gross), left: state === 'unpaid' ? cents(d.outstanding ?? d.gross) : 0,
      item: { source: 'document', document: d, ...(creditNotes.length > 0 ? { creditNotes } : {}), ...(note && !billed && !marked ? { toInvoice: true } : {}), ...(marked ? { notForInvoice: true } : {}) },
    };
  });
  const fromEntries = entries.map((x): Row => ({
    date: x.date, state: x.state === 'WRITTEN_OFF' ? 'written-off' : x.state === 'COLLECTED' ? 'paid' : 'unpaid', late: x.overdue, docType: x.external?.docType ?? null, external: Boolean(x.external),
    customerId: x.customerId, currency: x.currency, words: `${x.number} ${x.title ?? ''} ${x.client ?? ''} ${x.external?.number ?? ''}`.toLowerCase(), notSent: false,
    amount: cents(x.amount), left: x.state === 'WRITTEN_OFF' || x.state === 'COLLECTED' ? 0 : cents(x.left), item: x,
  }));
  return [...fromDocs, ...fromEntries].sort((a, b) => b.date.localeCompare(a.date));
}

export function fullIncome(docs: readonly Doc[], entries: readonly IncomeEntrySeed[], q: (key: string) => string | null | undefined, today: string): Record<string, unknown> {
  const all = rowsOf(docs, entries);
  const words = (q('q') ?? '').trim().toLowerCase();
  const state = q('state');
  const kept = all.filter((r) => (!state || (state === 'overdue' ? r.late : r.state === state))
    && (!q('customerId') || r.customerId === q('customerId')) && (!q('docType') || r.docType === q('docType')) && (q('source') !== 'external' || r.external)
    && (q('notSent') !== 'true' || r.notSent) && (!q('from') || r.date >= q('from')!) && (!q('to') || r.date <= q('to')!) && (!words || r.words.includes(words)));
  if (q('totals') !== 'true') return q('count') === 'only' ? { items: [], nextCursor: null, count: kept.length } : { items: kept.map((r) => r.item), nextCursor: null };
  const month = today.slice(0, 7);
  const scope = all.filter((r) => (!q('customerId') || r.customerId === q('customerId')) && (!q('currency') || r.currency === q('currency')));
  const totals = [...new Set(scope.map((r) => r.currency))].map((currency) => {
    const mine = scope.filter((r) => r.currency === currency);
    const sum = (rows: Row[], of: (r: Row) => number) => money(rows.reduce((n, r) => n + of(r), 0));
    return { currency, toCollect: sum(mine, (r) => r.left), late: sum(mine.filter((r) => r.late), (r) => r.left), collected: sum(mine.filter((r) => r.state === 'paid' && r.date.startsWith(month)), (r) => r.amount) };
  });
  return { items: q('count') === 'only' ? [] : kept.map((r) => r.item), nextCursor: null, totals, collectedMonth: month, count: kept.length };
}
