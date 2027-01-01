/**
 * MUT-2152 (ADR-637): reads what `document-flow.ts` derives from, for a page of documents at once (never per row): the
 * To issue items and client preferences (one `dueInputs` read), and the link graph each chain is cut from. No migration:
 * every link already exists.
 *
 * The graph walks the links that are stored: `originalId` (a credit note to its original; a receipt or tax
 * invoice/receipt to the tax invoice it pays or the transaction invoice it settles), quote conversions (a quote to the
 * documents issued from it) and `paidByOf` (a bill to the money documents whose money pays its Owed). Up to the root,
 * then down from every node, a level at a time, at most CHAIN_DEPTH levels each way and CHAIN_LIMIT documents a chain.
 * A money document linked to a bill only through its payment's allocation is found from the bill, not from itself.
 */
import type { IssuedDocumentRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { deriveStates, type DerivedState } from './derive-states.js';
import { CHAIN_LIMIT, chainOf, chainStateOf, nextStepsOf, type ChainItem, type ChainNode, type LinkVia, type NextSteps } from './document-flow.js';
import { preferenceOf } from './documents-due.js';
import { dueWithInputsOf } from './issuer-pack.js';
import { isLive } from './payment-request.js';
import { billsRequestShare, creditableMinorOf, hasNoOwnOwed, invoiceableMinor, owedOf, receiptMoneyOf, receiptPaymentIds } from './receipt-invoice.js';

/** The most links a chain walks from a document to its root, and from the root down (credit note → 320 → 300 → quote is 3). */
export const CHAIN_DEPTH = 4;

export interface DocumentFlow {
  nextSteps: NextSteps;
  chain: ChainItem[];
}

type FlowStore = Pick<LedgerStore, 'issuing' | 'receivables' | 'features' | 'payments'>;
type FlowProfile = Pick<Organization, 'id' | 'issuesInvoicesElsewhere' | 'ownerUserId' | 'personalOwnerUserId'>;

interface Graph {
  records: Map<string, IssuedDocumentRecord>;
  parents: Map<string, { id: string; via: LinkVia }>;
}

async function fetchMissing(store: FlowStore, organizationId: string, graph: Graph, ids: Iterable<string>): Promise<IssuedDocumentRecord[]> {
  const missing = [...new Set(ids)].filter((id) => !graph.records.has(id));
  const found = (await Promise.all(missing.map((id) => store.issuing.getById(organizationId, id)))).filter((d): d is IssuedDocumentRecord => d !== null);
  for (const d of found) graph.records.set(d.id, d);
  return found;
}

/** Up: each document's parent (its `originalId`, else the quote it was issued from), to the root. */
async function walkUp(store: FlowStore, organizationId: string, graph: Graph, start: readonly IssuedDocumentRecord[]): Promise<void> {
  let frontier = [...start];
  for (let depth = 0; depth < CHAIN_DEPTH && frontier.length > 0; depth += 1) {
    const fromQuote = await store.issuing.fromQuoteOf(organizationId, frontier.filter((d) => !d.originalId && d.docType !== 'QUOTE' && d.docType !== 'CREDIT_NOTE').map((d) => d.id));
    for (const d of frontier) {
      if (graph.parents.has(d.id)) continue;
      if (d.originalId) graph.parents.set(d.id, { id: d.originalId, via: 'ORIGINAL' });
      else {
        const q = fromQuote.get(d.id);
        if (q) graph.parents.set(d.id, { id: q.conversion.quoteId, via: 'QUOTE' });
      }
    }
    frontier = await fetchMissing(store, organizationId, graph, frontier.flatMap((d) => (graph.parents.has(d.id) ? [graph.parents.get(d.id)!.id] : [])));
  }
}

/** Down: every document issued against a node (by `originalId`, from a quote, or paying a bill's Owed), a level at a time. */
async function walkDown(store: FlowStore, organizationId: string, graph: Graph, cap: number): Promise<void> {
  let frontier = [...graph.records.values()];
  for (let depth = 0; depth < CHAIN_DEPTH && frontier.length > 0 && graph.records.size < cap; depth += 1) {
    const ids = new Set(frontier.map((d) => d.id));
    const [linked, quotes, paid] = await Promise.all([
      store.issuing.linkedDocuments(organizationId, { receivableIds: [], paymentIds: [], documentIds: [...ids] }),
      store.issuing.quoteRows(organizationId, frontier.filter((d) => d.docType === 'QUOTE').map((d) => d.id)),
      store.issuing.paidByOf(organizationId, frontier.filter((d) => d.docType === 'TAX_INVOICE' || d.docType === 'PAYMENT_REQUEST')),
    ]);
    const children = new Map<string, { id: string; via: LinkVia }>();
    for (const row of linked) if (row.originalId && ids.has(row.originalId) && !ids.has(row.id)) children.set(row.id, { id: row.originalId, via: 'ORIGINAL' });
    for (const [quoteId, rows] of quotes) for (const c of rows.conversions) if (!children.has(c.documentId)) children.set(c.documentId, { id: quoteId, via: 'QUOTE' });
    for (const [billId, refs] of paid) for (const r of refs) if (!children.has(r.id)) children.set(r.id, { id: billId, via: 'PAID_BY' });
    for (const [childId, parent] of children) if (!graph.parents.has(childId) && childId !== parent.id) graph.parents.set(childId, parent);
    const room = Math.max(0, cap - graph.records.size);
    frontier = await fetchMissing(store, organizationId, graph, [...children.keys()].filter((id) => !graph.records.has(id)).slice(0, room));
  }
}

async function chainsOf(store: FlowStore, organizationId: string, start: readonly IssuedDocumentRecord[], today: string): Promise<Map<string, ChainItem[]>> {
  const graph: Graph = { records: new Map(start.map((d) => [d.id, d])), parents: new Map() };
  await walkUp(store, organizationId, graph, start);
  await walkDown(store, organizationId, graph, CHAIN_LIMIT * start.length);
  // MUT-2539 (ADR-763): a delivery note an invoice names carries no money, so it is not a step of the money chain.
  for (const [id, parent] of graph.parents) if (graph.records.get(parent.id)?.docType === 'DELIVERY_NOTE') graph.parents.delete(id);
  const derived = await deriveStates(store, organizationId, [...graph.records.values()], today);
  const nodes = new Map<string, ChainNode>();
  for (const { document: d, state, quote } of derived) {
    const link = graph.parents.get(d.id);
    const parent = link ? graph.records.get(link.id) : undefined;
    nodes.set(d.id, { id: d.id, docType: d.docType, number: d.number, issuedAt: d.issuedAt, state: chainStateOf(d.docType, state.settlement, quote?.status ?? null), parent: link && parent ? { id: parent.id, docType: parent.docType, via: link.via } : null });
  }
  // MUT-2168 (ADR-642): a transaction invoice a tax invoice closed reads ISSUED (its money is collected on the 305); not one
  // whose tax invoice was credited (MUT-2194): it is open again.
  for (const n of nodes.values()) {
    const request = n.parent && n.docType === 'TAX_INVOICE' && n.state !== 'CREDITED' && n.parent.docType === 'PAYMENT_REQUEST' ? nodes.get(n.parent.id) : undefined;
    if (request && request.state !== 'CANCELLED') nodes.set(request.id, { ...request, state: 'ISSUED' });
  }
  return new Map(start.map((d) => [d.id, chainOf(nodes, d.id)]));
}

/**
 * MUT-2167 (ADR-642): of the page's receipts, those a tax invoice may still document (`receiptInvoiceRefusal`'s own
 * rules, read in a fixed number of reads): with a client, naming no invoice, every Received posted, and no live tax
 * invoice for the whole of it (MUT-2194). Answers each one's gross, or what is free when part is used (MUT-2835). The store asks again under the receipt's lock when the 305 is issued.
 */
async function receiptsWithoutTaxDocument(store: FlowStore, organizationId: string, documents: readonly IssuedDocumentRecord[]): Promise<Map<string, bigint>> {
  const receipts = documents.filter((d) => d.docType === 'RECEIPT' && d.customerId && !d.originalId && receiptPaymentIds(d).length > 0);
  if (receipts.length === 0) return new Map();
  const paymentIds = [...new Set(receipts.flatMap(receiptPaymentIds))];
  const [payments, linked] = await Promise.all([
    Promise.all(paymentIds.map((id) => store.payments.getById(organizationId, id))),
    store.issuing.linkedDocuments(organizationId, { receivableIds: [], paymentIds: [], documentIds: receipts.map((d) => d.id) }),
  ]);
  const posted = new Map(payments.flatMap((p) => (p?.status === 'POSTED' ? [[p.id, p] as const] : [])));
  const invoices = linked.filter((d) => d.docType === 'TAX_INVOICE' && d.receivableId === null && d.originalId);
  const credited = await creditedOf(store, organizationId, invoices.map((d) => d.id));
  const documented = new Set(invoices.filter((d) => isLive({ grossMinor: d.grossMinor, creditedMinor: credited.get(d.id) ?? 0n })).map((d) => d.originalId!));
  const out = new Map<string, bigint>();
  for (const r of receipts) {
    const standing = receiptPaymentIds(r).map((id) => posted.get(id));
    if (documented.has(r.id) || !standing.every((p) => p !== undefined)) continue;
    const openMinor = invoiceableMinor(r, receiptMoneyOf(standing));
    if (openMinor > 0n) out.set(r.id, openMinor);
  }
  return out;
}

/** Σ the credit notes on each document, in one read. */
async function creditedOf(store: Pick<FlowStore, 'issuing'>, organizationId: string, ids: readonly string[]): Promise<Map<string, bigint>> {
  const out = new Map<string, bigint>();
  if (ids.length === 0) return out;
  const rows = await store.issuing.linkedDocuments(organizationId, { receivableIds: [], paymentIds: [], documentIds: ids });
  for (const n of rows) if (n.docType === 'CREDIT_NOTE' && n.originalId) out.set(n.originalId, (out.get(n.originalId) ?? 0n) + n.grossMinor);
  return out;
}

/** MUT-2194: of the page's tax invoices with no Owed of their own, what a credit note may credit now. */
async function creditableWithoutOwed(store: FlowStore, organizationId: string, documents: readonly IssuedDocumentRecord[]): Promise<Map<string, bigint>> {
  const invoices = documents.filter(hasNoOwnOwed);
  if (invoices.length === 0) return new Map();
  const owedIds = [...new Set(invoices.filter(billsRequestShare).map((d) => owedOf(d)!))];
  const [credited, owed] = await Promise.all([creditedOf(store, organizationId, invoices.map((d) => d.id)), owedIds.length ? store.receivables.getByIds(organizationId, owedIds) : []]);
  const owedById = new Map(owed.map((r) => [r.id, r]));
  return new Map(invoices.map((d) => [d.id, creditableMinorOf(d, owedById.get(owedOf(d) ?? '') ?? null, credited.get(d.id) ?? 0n)]));
}

/**
 * The next steps and the chain of each derived document. `quotesOn` is the QUOTES flag. A profile that issues its
 * invoices elsewhere, or has no business type yet, gets no step (its chains still read).
 */
export async function documentFlowsOf(store: FlowStore, organization: FlowProfile, derived: readonly DerivedState[], options: { today: string; quotesOn: boolean }): Promise<Map<string, DocumentFlow>> {
  if (derived.length === 0) return new Map();
  const [{ inputs, pack, items }, chains, undocumented, creditable] = await Promise.all([
    dueWithInputsOf(store, organization),
    chainsOf(store, organization.id, derived.map((d) => d.document), options.today),
    receiptsWithoutTaxDocument(store, organization.id, derived.map((d) => d.document)),
    creditableWithoutOwed(store, organization.id, derived.map((d) => d.document)),
  ]);
  const rule = organization.issuesInvoicesElsewhere === true || !inputs.dealerType ? null : (pack.dealer.types.find((d) => d.value === inputs.dealerType) ?? null);
  return new Map(
    derived.map(({ document: d, state, quote }) => [
      d.id,
      {
        nextSteps: nextStepsOf({
          doc: { id: d.id, docType: d.docType, currency: d.currency, settlement: state.settlement, outstandingMinor: state.outstandingMinor, quote: quote ? { status: quote.status, remainingMinor: quote.remainingMinor } : null, withoutTaxDocumentMinor: undocumented.get(d.id) ?? null, creditableMinor: creditable.get(d.id) ?? null },
          rule,
          preference: preferenceOf(inputs, d.customerId),
          due: items,
          quotesOn: options.quotesOn,
        }),
        chain: chains.get(d.id) ?? [],
      },
    ]),
  );
}
