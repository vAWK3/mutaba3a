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
    // as the server: the receipts that paid an invoice are named on its own item
    const paidBy = docs.filter((x) => x.originalId === d.id && (x.docType === 'RECEIPT' || x.docType === 'TAX_INVOICE_RECEIPT')).map((x) => ({ id: x.id, docType: x.docType, number: x.number, displayNumber: String(x.displayNumber ?? x.number) })).reverse();
    return {
      date: d.documentDate, state, late: d.overdue === true, docType: d.docType, external: false, customerId: (d.customerId as string | null) ?? null, currency: d.currency,
      words: `${String(d.displayNumber ?? d.number)} ${(d.customer as { name?: string } | undefined)?.name ?? ''}`.toLowerCase(), notSent: (d.delivery as { state?: string } | undefined)?.state === 'NOT_SENT',
      amount: cents(d.gross), left: state === 'unpaid' ? cents(d.outstanding ?? d.gross) : 0,
      item: { source: 'document', document: paidBy.length > 0 ? { paidBy, ...d } : d, ...(creditNotes.length > 0 ? { creditNotes } : {}), ...(note && !billed && !marked ? { toInvoice: true } : {}), ...(marked ? { notForInvoice: true } : {}) },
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
    && (!q('customerId') || r.customerId === q('customerId')) && (!q('currency') || r.currency === q('currency')) && (!q('docType') || r.docType === q('docType')) && (q('source') !== 'external' || r.external)
    && (q('notSent') !== 'true' || r.notSent) && (!q('from') || r.date >= q('from')!) && (!q('to') || r.date <= q('to')!) && (!words || r.words.includes(words)));
  // MUT-2616: the total row, each row adding what it leads with.
  const leftOnly = state === 'unpaid' || state === 'overdue';
  const rowTotals = q('rowTotals') === 'true' ? { rowTotals: [...new Set(kept.map((r) => r.currency))].sort().map((currency) => ({ currency, amount: money(kept.filter((r) => r.currency === currency).reduce((n, r) => n + (leftOnly ? r.left : r.amount), 0)) })) } : {};
  if (q('totals') !== 'true') return q('count') === 'only' ? { items: [], nextCursor: null, count: kept.length } : { items: kept.map((r) => r.item), nextCursor: null, ...rowTotals };
  const month = today.slice(0, 7);
  const scope = all.filter((r) => (!q('customerId') || r.customerId === q('customerId')) && (!q('currency') || r.currency === q('currency')));
  const totals = [...new Set(scope.map((r) => r.currency))].map((currency) => {
    const mine = scope.filter((r) => r.currency === currency);
    const sum = (rows: Row[], of: (r: Row) => number) => money(rows.reduce((n, r) => n + of(r), 0));
    return { currency, toCollect: sum(mine, (r) => r.left), late: sum(mine.filter((r) => r.late), (r) => r.left), collected: sum(mine.filter((r) => r.state === 'paid' && r.date.startsWith(month)), (r) => r.amount) };
  });
  return { items: q('count') === 'only' ? [] : kept.map((r) => r.item), nextCursor: null, totals, collectedMonth: month, count: kept.length };
}

type Cust = { id: string; name: string };
type OwedRec = { id: string; customerId: string; origin: string; currency: string; gross: string; credited: string; outstanding: string; dueDate: string; postingDate: string; title: string | null; number?: string; status: string; writtenOff: { amount: string; date?: string | null; on?: string | null; reason: string | null } | null };
type PaidRec = { id: string; number: string; customerId: string | null; origin: string; currency: string; amount: string; unallocated: string; receivedOn: string; status: string };

// Thousandths, so a dinar keeps its third decimal; two decimals otherwise.
const mils = (v: unknown) => Math.round(Number(v ?? 0) * 1000);
const amountOf = (n: number) => (n / 1000).toFixed(n % 10 === 0 ? 2 : 3);

/** The rows the server builds from the Owed and Received no document stands for (server/src/income/undocumented-amounts.ts); a seeded entry wins. */
export function entriesFromLedger(seeded: readonly IncomeEntrySeed[], receivables: readonly OwedRec[], payments: readonly PaidRec[], customers: readonly Cust[], today: string, documents: { toIssue: readonly string[]; elsewhere: boolean } = { toIssue: [], elsewhere: false }): IncomeEntrySeed[] {
  // As the server marks an entry no document stands for: to attach where it issues elsewhere, to issue where one is due.
  const markOf = (id: string): IncomeEntrySeed['mark'] => (documents.elsewhere ? 'TO_ATTACH' : documents.toIssue.includes(id) ? 'TO_ISSUE' : 'WITHOUT_DOCUMENT');
  const has = (id: string) => seeded.some((e) => e.id === id);
  const name = (id: string | null) => customers.find((c) => c.id === id)?.name ?? null;
  const owed = receivables.filter((r) => r.origin !== 'ISSUED_DOCUMENT' && r.status !== 'VOID' && !has(r.id)).flatMap((r): IncomeEntrySeed[] => {
    const left = mils(r.outstanding);
    const off = r.writtenOff ? mils(r.writtenOff.amount) : 0;
    const amount = mils(r.gross) - mils(r.credited) - off;
    const base = { source: 'owed' as const, id: r.id, number: r.number ?? 'CHG', title: r.title, customerId: r.customerId, client: name(r.customerId), date: r.postingDate, dueDate: r.dueDate, currency: r.currency, mark: markOf(r.id) };
    const rows: IncomeEntrySeed[] = amount > 0 ? [{ ...base, overdue: !off && left > 0 && r.dueDate < today, amount: amountOf(amount), left: amountOf(off ? 0 : left), state: off || left === 0 ? 'COLLECTED' : left < amount ? 'PARTLY_COLLECTED' : 'TO_COLLECT' }] : [];
    if (r.writtenOff) rows.push({ ...base, overdue: false, amount: amountOf(off), left: '0.00', state: 'WRITTEN_OFF', writtenOff: { receivableId: r.id, amount: amountOf(off), on: r.writtenOff.on ?? r.writtenOff.date ?? null, reason: r.writtenOff.reason } });
    return rows;
  });
  const received = payments.filter((p) => p.status === 'POSTED' && p.origin !== 'ISSUED_DOCUMENT' && mils(p.unallocated) > 0 && !has(p.id)).map((p): IncomeEntrySeed => (
    { source: 'received', id: p.id, number: p.number, title: null, customerId: p.customerId, client: name(p.customerId), date: p.receivedOn, dueDate: null, overdue: false, amount: amountOf(mils(p.unallocated)), left: '0.00', currency: p.currency, state: 'COLLECTED', mark: markOf(p.id) }
  ));
  return [...owed, ...received];
}
