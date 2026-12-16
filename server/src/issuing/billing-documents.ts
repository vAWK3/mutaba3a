import { rolesOf } from '../income/amount-backing.js';
import { ISSUED_DOC_TYPES, type IssuedDocType } from './types.js';

/**
 * MUT-2069 (epic MUT-2025, layout C): which issued documents each stand for one amount, so the document-first list
 * (`GET /v1/issued-documents?billing=true`) shows every amount once, and which money documents paid a listed one
 * (`paidBy`). Pure; the memory store applies it directly and Postgres mirrors it in `billingWhere` (prisma.ts), the
 * store contract holding the two together. Roles are MUT-2027's (`rolesOf`), never a second type list:
 *
 *  - a **bill** (roles exactly BILLS: the 305 tax invoice, the 300 transaction invoice) stands for its Owed; a cancelled
 *    transaction invoice (MUT-662 D18) stands for nothing;
 *  - a **money document** (PROVES_PAYMENT: the 320 tax invoice/receipt, the 400 receipt) stands for its amount unless it
 *    was issued against a bill: it refers to one (`originalId`), or its money pays an Owed a live bill bills (a lump
 *    sum's per-entry document only for its own share). Then it is in that bill's `paidBy`, never a row;
 *  - anything else (a credit note, MUT-1975's quote) stands for no amount.
 */
const isBill = (docType: string) => {
  const roles = rolesOf(docType);
  return roles.length === 1 && roles[0] === 'BILLS';
};
const provesPayment = (docType: string) => rolesOf(docType).includes('PROVES_PAYMENT');

/** 305 and 300. */
export const BILL_DOC_TYPES: readonly IssuedDocType[] = ISSUED_DOC_TYPES.filter(isBill);
/** 320 and 400. */
export const MONEY_DOC_TYPES: readonly IssuedDocType[] = ISSUED_DOC_TYPES.filter(provesPayment);

/** What `standsForAmount` reads beyond the document's type. */
export interface BillingFacts {
  /** A transaction invoice cancelled by its own record. */
  cancelled: boolean;
  /** The type of the document `originalId` names; null without one. */
  originalType: string | null;
  /** Its money pays (a live allocation) an Owed billed by a live bill. */
  paysBilledOwed: boolean;
}

export function standsForAmount(docType: string, facts: BillingFacts): boolean {
  if (isBill(docType)) return !facts.cancelled;
  if (!provesPayment(docType)) return false;
  return !(facts.originalType !== null && isBill(facts.originalType)) && !facts.paysBilledOwed;
}

/** A money document as `paidBy` and `paysBilledOwed` read it. */
export interface MoneyDocument {
  id: string;
  docType: IssuedDocType;
  number: number;
  documentDate: string;
  issuedAt: Date;
  originalId: string | null;
  /** MUT-85: a lump sum's per-entry document documents only this Owed's share. */
  shareReceivableId: string | null;
  /** Its payment and its later payment lines' payments. */
  paymentIds: readonly string[];
}

/** Which Owed a money document's money pays: the live allocations of its payments, narrowed to its share. */
export function owedPaidBy(doc: Pick<MoneyDocument, 'shareReceivableId' | 'paymentIds'>, owedOfPayment: ReadonlyMap<string, readonly string[]>): string[] {
  const owed = [...new Set(doc.paymentIds.flatMap((p) => owedOfPayment.get(p) ?? []))];
  return doc.shareReceivableId === null ? owed : owed.filter((id) => id === doc.shareReceivableId);
}

export interface PaidByRef {
  id: string;
  docType: IssuedDocType;
  number: number;
}

/**
 * The money documents that paid a listed bill: those referring to it, and those whose money pays its Owed; oldest first
 * (document date, issue time, id). A lump sum over several bills is in each one's list. Empty for anything but a bill.
 */
export function paidByOf(listed: { id: string; docType: string; receivableId: string | null }, candidates: readonly MoneyDocument[], owedOfPayment: ReadonlyMap<string, readonly string[]>): PaidByRef[] {
  if (!isBill(listed.docType)) return [];
  return candidates
    .filter((d) => d.id !== listed.id && provesPayment(d.docType))
    .filter((d) => d.originalId === listed.id || (listed.receivableId !== null && owedPaidBy(d, owedOfPayment).includes(listed.receivableId)))
    .sort((a, b) => (a.documentDate !== b.documentDate ? (a.documentDate < b.documentDate ? -1 : 1) : a.issuedAt.getTime() - b.issuedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)))
    .map((d) => ({ id: d.id, docType: d.docType, number: d.number }));
}
