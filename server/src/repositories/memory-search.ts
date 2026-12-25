import { billOutstanding } from '../bills/state.js';
import { outstandingMinorOf } from '../money/outstanding.js';
import { countsOn } from '../summaries/compute.js';
import { amountFound, chequeNumberFound, compareDated, compareNamed, documentNumberFound, idNumberFound, phoneFound, textFound, type SearchBalance, type SearchHit, type SearchRepository, type SearchScope } from '../search/global-search.js';
import type { BillRecord, ChequeRow, CustomerRecord, ExpenseRecord, IssuedDocumentRecord, ProjectRecord, QuoteDraftRecord, ReceivableRecord, VendorRecord } from './ports.js';

/** What the search reads of the memory store: its live maps, and the store's own readings of a receipt and a cheque's other side. */
export interface SearchedMaps {
  customers: ReadonlyMap<string, CustomerRecord>;
  projects: ReadonlyMap<string, ProjectRecord>;
  vendors: ReadonlyMap<string, VendorRecord>;
  vendorNames: ReadonlyMap<string, { vendorId: string; name: string }>;
  expenses: ReadonlyMap<string, ExpenseRecord>;
  bills: ReadonlyMap<string, BillRecord>;
  receivables: ReadonlyMap<string, ReceivableRecord>;
  documents: ReadonlyMap<string, IssuedDocumentRecord>;
  drafts(organizationId: string): Promise<QuoteDraftRecord[]>;
  cheques(): ChequeRow[];
  hasReceipt(expenseId: string): boolean;
}

const EMPTY = { name: null, detail: null, number: null, amountMinor: null, currency: null, on: null } as const;

/** MUT-2546 (ADR-765): the one search on the memory store, by the rules of search/global-search.ts. */
export function memorySearch(maps: SearchedMaps): SearchRepository {
  const inScopes = <T extends { organizationId: string }>(rows: Iterable<T>, scopes: readonly SearchScope[], keep: (row: T, scope: SearchScope) => boolean): T[] => {
    const byId = new Map(scopes.map((s) => [s.organizationId, s]));
    return [...rows].filter((r) => {
      const scope = byId.get(r.organizationId);
      return scope !== undefined && keep(r, scope);
    });
  };
  const customerName = (d: IssuedDocumentRecord) => (typeof d.customer.name === 'string' ? d.customer.name : null);
  const documentHit = (d: IssuedDocumentRecord): SearchHit => ({ ...EMPTY, organizationId: d.organizationId, id: d.id, name: customerName(d), number: String(d.number), amountMinor: d.grossMinor, currency: d.currency, on: d.documentDate, docType: d.docType });
  const rootOf = (d: IssuedDocumentRecord) => d.quoteRootId ?? d.id;
  const balances = (rows: Iterable<{ organizationId: string; id: string; currency: string; minor: bigint }>, asked: ReadonlyArray<{ organizationId: string; id: string }>): SearchBalance[] => {
    const wanted = new Set(asked.map((a) => `${a.organizationId}|${a.id}`));
    const sums = new Map<string, SearchBalance>();
    for (const r of rows) {
      if (r.minor <= 0n || !wanted.has(`${r.organizationId}|${r.id}`)) continue;
      const key = `${r.organizationId}|${r.id}|${r.currency}`;
      sums.set(key, { ...r, minor: (sums.get(key)?.minor ?? 0n) + r.minor });
    }
    return [...sums].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, v]) => v);
  };

  return {
    customers: async (scopes, term, limit) =>
      inScopes(maps.customers.values(), scopes, (c) => textFound(term, [c.name, c.contactName]) || phoneFound(term, c.phone) || idNumberFound(term, c.taxId))
        .map((c): SearchHit => ({ ...EMPTY, organizationId: c.organizationId, id: c.id, name: c.name }))
        .sort(compareNamed(term))
        .slice(0, limit),
    suppliers: async (scopes, term, limit) => {
      const names = new Map<string, string[]>();
      for (const n of maps.vendorNames.values()) names.set(n.vendorId, [...(names.get(n.vendorId) ?? []), n.name]);
      const evidenced = (v: VendorRecord) =>
        [...maps.bills.values()].some((b) => b.vendorId === v.id && b.status === 'OPEN' && !b.deletedAt) || [...maps.expenses.values()].some((e) => e.vendorId === v.id && !e.deletedAt && maps.hasReceipt(e.id));
      return inScopes(maps.vendors.values(), scopes, (v, scope) => ([v.canonicalName, ...(names.get(v.id) ?? [])].some((n) => textFound(term, [n])) || phoneFound(term, v.phone) || idNumberFound(term, v.registrationNo)) && (!scope.withReceipt || evidenced(v)))
        .map((v): SearchHit => ({ ...EMPTY, organizationId: v.organizationId, id: v.id, name: v.canonicalName }))
        .sort(compareNamed(term))
        .slice(0, limit);
    },
    projects: async (scopes, term, limit) =>
      inScopes(maps.projects.values(), scopes, (p) => !p.isMatter && textFound(term, [p.name]))
        .map((p): SearchHit => ({ ...EMPTY, organizationId: p.organizationId, id: p.id, name: p.name, detail: p.customerId ? (maps.customers.get(p.customerId)?.name ?? null) : null }))
        .sort(compareNamed(term))
        .slice(0, limit),
    matters: async (scopes, term, limit) =>
      inScopes(maps.projects.values(), scopes, (p) => p.isMatter && textFound(term, [p.name]))
        .map((p): SearchHit => ({ ...EMPTY, organizationId: p.organizationId, id: p.id, name: p.name, detail: p.customerId ? (maps.customers.get(p.customerId)?.name ?? null) : null }))
        .sort(compareNamed(term))
        .slice(0, limit),
    quotes: async (scopes, term, limit) => {
      const quotes = inScopes(maps.documents.values(), scopes, (d) => d.docType === 'QUOTE');
      const replaced = new Set(quotes.flatMap((d) => d.quoteReplacesId ?? []));
      const found = new Set(quotes.filter((d) => documentNumberFound(term, 'QUOTE', d.number)).map(rootOf));
      return quotes
        .filter((d) => !replaced.has(d.id))
        .filter((d) => textFound(term, [customerName(d), d.customerOrderRef]) || d.lines.some((l) => textFound(term, [l.description])) || amountFound(term, d.grossMinor, d.currency) || found.has(rootOf(d)))
        .map((d): SearchHit => ({ ...documentHit(d), detail: d.lines[0]?.description ?? null, round: d.quoteRound ?? 1 }))
        .sort(compareDated)
        .slice(0, limit);
    },
    quoteDrafts: async (scopes, term, limit) => {
      const rows = (await Promise.all(scopes.map((s) => maps.drafts(s.organizationId)))).flat();
      const nameOf = (d: QuoteDraftRecord) => (d.customerId ? (maps.customers.get(d.customerId)?.name ?? null) : null);
      return rows
        .filter((d) => textFound(term, [d.title, nameOf(d)]) || (d.grossMinor !== null && amountFound(term, d.grossMinor, d.currency)))
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((d): SearchHit => ({ ...EMPTY, organizationId: d.organizationId, id: d.id, name: nameOf(d), detail: d.title, amountMinor: d.grossMinor, currency: d.currency }));
    },
    documents: async (scopes, term, limit) =>
      inScopes(maps.documents.values(), scopes, (d) => d.docType !== 'QUOTE' && (textFound(term, [customerName(d), d.customerOrderRef]) || documentNumberFound(term, d.docType, d.number) || amountFound(term, d.grossMinor, d.currency)))
        .map(documentHit)
        .sort(compareDated)
        .slice(0, limit),
    expenses: async (scopes, term, limit) => {
      const supplier = (e: ExpenseRecord) => (e.vendorId ? (maps.vendors.get(e.vendorId)?.canonicalName ?? null) : null);
      return inScopes(
        maps.expenses.values(),
        scopes,
        (e, scope) =>
          !e.deletedAt && (!scope.createdByUserId || e.createdByUserId === scope.createdByUserId) && (!scope.withReceipt || maps.hasReceipt(e.id)) && (textFound(term, [e.title, e.vendor, supplier(e)]) || amountFound(term, e.amountMinor, e.currency)),
      )
        .map((e): SearchHit => ({ ...EMPTY, organizationId: e.organizationId, id: e.id, name: supplier(e) ?? e.vendor, detail: e.title, amountMinor: e.amountMinor, currency: e.currency, on: e.occurredOn }))
        .sort(compareDated)
        .slice(0, limit);
    },
    bills: async (scopes, term, limit) => {
      const supplier = (b: BillRecord) => maps.vendors.get(b.vendorId)?.canonicalName ?? null;
      return inScopes(maps.bills.values(), scopes, (b) => !b.deletedAt && (textFound(term, [b.title, b.vendor, b.reference, supplier(b)]) || amountFound(term, b.grossMinor, b.currency)))
        .map((b): SearchHit => ({ ...EMPTY, organizationId: b.organizationId, id: b.id, name: supplier(b), detail: b.title, number: b.reference, amountMinor: b.grossMinor, currency: b.currency, on: b.dueDate }))
        .sort(compareDated)
        .slice(0, limit);
    },
    cheques: async (scopes, term, limit) => {
      const side = (q: ChequeRow) => q.counterparty?.name ?? q.drawerName ?? q.payeeName;
      return inScopes(maps.cheques(), scopes, (q) => textFound(term, [side(q), q.drawerName, q.payeeName]) || chequeNumberFound(term, q.number) || amountFound(term, q.amountMinor, q.currency))
        .map((q): SearchHit => ({ ...EMPTY, organizationId: q.organizationId, id: q.id, name: side(q), number: q.number, amountMinor: q.amountMinor, currency: q.currency, on: q.maturityOn, direction: q.direction }))
        .sort(compareDated)
        .slice(0, limit);
    },
    owedBy: async (customers) => {
      const asOf = new Map(customers.map((c) => [`${c.organizationId}|${c.id}`, c.asOf]));
      const counted = [...maps.receivables.values()].filter((r) => r.status === 'OPEN' && !r.deletedAt && countsOn(r, asOf.get(`${r.organizationId}|${r.customerId}`) ?? ''));
      return balances(counted.map((r) => ({ organizationId: r.organizationId, id: r.customerId, currency: r.currency, minor: outstandingMinorOf(r) })), customers);
    },
    toPayTo: async (suppliers) =>
      balances([...maps.bills.values()].filter((b) => b.status === 'OPEN' && !b.deletedAt).map((b) => ({ organizationId: b.organizationId, id: b.vendorId, currency: b.currency, minor: billOutstanding(b) })), suppliers),
  };
}
