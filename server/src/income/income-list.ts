/**
 * MUT-2539 (ADR-763): the whole Income list. On top of the documents (`billing=true`) and the undocumented amounts
 * (MUT-2386), it holds what neither shows: the entries whose invoice was issued in another program, and the written-off
 * part of an Owed. Pure; every amount is in one row, as there. A row's `kind` only orders and pages it: a written-off part
 * is its own row next to what was collected of the same Owed.
 */
import type { IsoDate } from '../dates.js';
import type { JurisdictionPack } from '../jurisdictions/index.js';
import type { ExternalInvoiceDocType } from '../repositories/ports.js';
import type { IssuedDocType } from '../issuing/types.js';
import { matchesAmount, undocumentedAmounts, type AmountFilter, type AmountsInput, type AmountsPayment, type AmountsReceivable, type UndocumentedAmount, type UndocumentedMark, type UndocumentedState } from './undocumented-amounts.js';

export interface ExternalOfEntry {
  number: string;
  documentDate: IsoDate;
  /** What it is, in the issued documents' own words; null for a day's total. */
  docType: IssuedDocType | null;
  /** MUT-2793: how many originals stand behind the entry (a day's total), when more than one. */
  papers?: number;
}

export type IncomeRowKind = 'owed' | 'received' | 'written_off';
export interface IncomeRow extends Omit<UndocumentedAmount, 'state' | 'mark'> {
  kind: IncomeRowKind;
  projectId: string | null;
  state: UndocumentedState | 'WRITTEN_OFF';
  mark: UndocumentedMark | 'ISSUED_ELSEWHERE';
  external: ExternalOfEntry | null;
}

export interface IncomeListInput extends Omit<AmountsInput, 'receivables' | 'payments'> {
  receivables: ReadonlyArray<AmountsReceivable & { projectId: string | null }>;
  payments: ReadonlyArray<AmountsPayment & { projectId: string | null }>;
}

const min0 = (n: bigint) => (n > 0n ? n : 0n);
const EXTERNAL_TYPES: Readonly<Record<ExternalInvoiceDocType, IssuedDocType | null>> = { TAX_INVOICE: 'TAX_INVOICE', INVOICE_RECEIPT: 'TAX_INVOICE_RECEIPT', RECEIPT: 'RECEIPT', CREDIT_NOTE: 'CREDIT_NOTE', DAILY_SUMMARY: null };

/** The invoice an entry shows: the whole one, else the first of its parts. A type never asked reads by the entry (MUT-507). */
export function externalOf(records: ReadonlyArray<{ entryKind: string; number: string; documentDate: string; part: boolean; docType: ExternalInvoiceDocType | null }>): ExternalOfEntry | null {
  const shown = records.find((r) => !r.part) ?? records[0];
  if (!shown) return null;
  const papers = shown.part && records.length > 1 ? { papers: records.length } : {};
  return { number: shown.number, documentDate: shown.documentDate, docType: shown.docType ? EXTERNAL_TYPES[shown.docType] : shown.entryKind === 'OWED' ? 'TAX_INVOICE' : 'TAX_INVOICE_RECEIPT', ...papers };
}

/** Every row that is not one of the profile's own documents, newest first (`compareRows`). */
export function incomeRows(input: IncomeListInput, externals: { owed: ReadonlyMap<string, ExternalOfEntry>; received: ReadonlyMap<string, ExternalOfEntry> }, pack: Pick<JurisdictionPack, 'currency'>, today: IsoDate): IncomeRow[] {
  const projectOf = new Map([...input.receivables, ...input.payments].map((e) => [e.id, e.projectId]));
  const rows: IncomeRow[] = undocumentedAmounts(input, pack, today).map((row) => ({ ...row, kind: row.source, projectId: projectOf.get(row.id) ?? null, external: null }));

  const own = (r: AmountsReceivable) => !r.deleted && r.origin !== 'ISSUED_DOCUMENT' && !r.documented && !r.paymentRequestId;
  const payments = input.payments.filter((p) => p.status === 'POSTED' && p.origin !== 'ISSUED_DOCUMENT' && !p.documented);
  const paidBy = new Map<string, bigint>();
  for (const p of payments) for (const a of p.allocations) if (!p.documentedShares?.includes(a.receivableId)) paidBy.set(a.receivableId, (paidBy.get(a.receivableId) ?? 0n) + a.amountMinor);

  for (const r of input.receivables) {
    if (!own(r)) continue;
    const left = min0(r.grossMinor - r.creditedMinor - r.paidMinor - r.writtenOffMinor);
    const external = r.externalInvoice ? (externals.owed.get(r.id) ?? null) : null;
    const base = { source: 'owed' as const, id: r.id, number: r.number, title: r.title, customerId: r.customerId, customerName: r.customerName, date: external?.documentDate ?? r.postingDate, dueDate: r.dueDate, currency: r.currency, projectId: r.projectId, external };
    if (r.externalInvoice) {
      const paid = paidBy.get(r.id) ?? 0n;
      if (left + paid > 0n) rows.push({ ...base, kind: 'owed', overdue: left > 0n && r.dueDate < today, amountMinor: left + paid, leftMinor: left, state: left === 0n ? 'COLLECTED' : paid > 0n ? 'PARTLY_COLLECTED' : 'TO_COLLECT', mark: 'ISSUED_ELSEWHERE' });
    }
    if (r.writtenOffMinor > 0n) rows.push({ ...base, kind: 'written_off', overdue: false, amountMinor: r.writtenOffMinor, leftMinor: 0n, state: 'WRITTEN_OFF', mark: r.externalInvoice ? 'ISSUED_ELSEWHERE' : 'WITHOUT_DOCUMENT' });
  }
  // Money received with an invoice from another program: what its Owed's row, or a document, does not already show.
  const undocumentedOwed = new Set(input.receivables.filter((r) => own(r) && !r.externalInvoice).map((r) => r.id));
  for (const p of payments) {
    if (!p.externalInvoice) continue;
    const external = externals.received.get(p.id) ?? null;
    const onOwed = p.allocations.filter((a) => undocumentedOwed.has(a.receivableId) && !p.documentedShares?.includes(a.receivableId)).reduce((sum, a) => sum + a.amountMinor, 0n);
    const amount = min0(p.amountMinor - p.allocatedMinor) + onOwed;
    if (amount === 0n) continue;
    rows.push({ source: 'received', kind: 'received', id: p.id, number: p.number, title: null, customerId: p.customerId, customerName: p.customerName, date: external?.documentDate ?? p.receivedOn, dueDate: null, overdue: false, amountMinor: amount, leftMinor: 0n, currency: p.currency, projectId: p.projectId, state: 'COLLECTED', mark: 'ISSUED_ELSEWHERE', external });
  }
  return rows.sort(compareRows);
}

export type IncomeRowKey = Pick<IncomeRow, 'date' | 'kind' | 'id'>;
const RANK: Readonly<Record<IncomeRowKind, number>> = { owed: 0, received: 1, written_off: 2 };

/** Newest day first; on one day the Owed, the Received, then the written-off parts; then by id (as `compareAmounts`). */
export function compareRows(a: IncomeRowKey, b: IncomeRowKey): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.kind !== b.kind) return RANK[a.kind] - RANK[b.kind];
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export interface IncomeRowFilter extends Omit<AmountFilter, 'state'> {
  state?: AmountFilter['state'] | 'written-off';
  projectId?: string;
  docType?: IssuedDocType;
  /** Only what another program issued. */
  external?: boolean;
}

export function matchesRow(row: IncomeRow, filter: IncomeRowFilter): boolean {
  const { state, projectId, docType, external, ...shared } = filter;
  const writtenOff = row.state === 'WRITTEN_OFF';
  if (state === 'written-off' ? !writtenOff : state !== undefined && writtenOff) return false;
  if (projectId && row.projectId !== projectId) return false;
  if (external && !row.external && row.mark !== 'ISSUED_ELSEWHERE') return false;
  // An amount with no document has no type.
  if (docType && row.external?.docType !== docType) return false;
  const amount: UndocumentedAmount = { ...row, state: row.state === 'WRITTEN_OFF' ? 'COLLECTED' : row.state, mark: 'WITHOUT_DOCUMENT' };
  if (matchesAmount(amount, { ...shared, ...(state && state !== 'written-off' ? { state } : {}) })) return true;
  // The number people know it by is the other program's.
  return !!shared.search && row.external !== null && row.external.number.toUpperCase() === shared.search.numberTerm && matchesAmount(amount, { ...shared, search: null, ...(state && state !== 'written-off' ? { state } : {}) });
}
