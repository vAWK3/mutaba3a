import type { AttachmentStorage } from '../attachments/storage.js';
import { todayFor } from '../agreements/compose.js';
import { PeriodClosed } from '../close/period.js';
import { ApiError } from '../errors.js';
import type { ReceiptActor } from '../expenses/receipts-compose.js';
import { approveItem } from '../income-invoices/approve.js';
import { effectiveFieldsOf, mergedEdits } from '../income-invoices/fields.js';
import { suggestionFor } from '../income-invoices/suggest.js';
import { formatMoney, type Currency } from '../money.js';
import type { ApprovalNotices } from '../expenses/approval-notices.js';
import { approveReceipt } from '../receipts/approve-core.js';
import { LockConflict } from '../repositories/memory.js';
import type { ExpenseReceiptRecord, IncomeInvoiceDocType, IncomeInvoiceRecord, LedgerStore, ReceiptParty, VendorRecord } from '../repositories/ports.js';
import { invoiceGaps, receiptGaps } from '../review/gaps.js';
import { receiptToInvoiceCopy } from '../review/reroute.js';
import type { ReviewMissing } from '../review/types.js';
import { approvalContextOf, moveInvoiceToReceipt } from '../routes/income-invoices.js';
import { categoryForVendor, factsOf, type UnassignedRecord, type UnassignedScope } from './rows.js';

/**
 * MUT-2547 (ADR-762): a file gets its customer or supplier. A supplier's file is money out (a receipt), a customer's is
 * money in (an invoice copy); the file changes kind first when it has to, by the existing re-route. Then:
 *
 *   everything else is known   → approved by the source's own approval, so it counts from now (`filed`)
 *   something is missing        → back to Waiting for you with its party filled in, where its review asks for it (`waiting`)
 *   the approval says no        → it stays here, with the reason (`refused`)
 */
export type AssignTo = { kind: 'CUSTOMER'; id: string } | { kind: 'CUSTOMER'; name: string; taxNumber?: string | null | undefined } | { kind: 'SUPPLIER'; id: string } | { kind: 'SUPPLIER'; name: string; taxNumber?: string | null | undefined; phone?: string | null | undefined };

export const ASSIGN_REFUSALS = ['NOT_FOUND', 'CHANGED', 'NOT_ALLOWED', 'STILL_READING', 'REFUSED'] as const;
export interface AssignOutcome {
  status: 'filed' | 'waiting' | 'refused';
  reason: (typeof ASSIGN_REFUSALS)[number] | null;
  /** The approval's own code, when it refused. */
  code: string | null;
  missing: ReviewMissing[];
  entry: { kind: 'EXPENSE' | 'OWED' | 'RECEIVED' | 'FILE'; id: string } | null;
}

export interface AssignDeps {
  /** MUT-2525: tells the approvers when a filed expense waits. */
  notices: ApprovalNotices;
  scope: UnassignedScope;
  /** Beneath the guard, for the re-route's copies (its permissions are checked on `scope.store` first). */
  rawStore: LedgerStore;
  storage: AttachmentStorage;
  scanning: boolean;
  actor: ReceiptActor;
  batchKey: string;
  /** The customers this request has added, by name and number: many files for one new customer make one customer. */
  added: Map<string, string>;
}

export const refused = (reason: NonNullable<AssignOutcome['reason']>, code: string | null = null): AssignOutcome => ({ status: 'refused', reason, code, missing: [], entry: null });
const waiting = (missing: ReviewMissing[]): AssignOutcome => ({ status: 'waiting', reason: null, code: null, missing, entry: null });
const filed = (kind: NonNullable<AssignOutcome['entry']>['kind'], id: string): AssignOutcome => ({ status: 'filed', reason: null, code: null, missing: [], entry: { kind, id } });

/** What a receipt that turns out to be a customer's is, as an invoice copy; anything not a sale's own document is asked. */
const DOC_TYPES: Partial<Record<NonNullable<ExpenseReceiptRecord['documentKind']>, IncomeInvoiceDocType>> = { TAX_INVOICE: 'TAX_INVOICE', TAX_INVOICE_RECEIPT: 'INVOICE_RECEIPT', RECEIPT: 'RECEIPT', CARD_SLIP: 'RECEIPT', CREDIT_NOTE: 'CREDIT_NOTE' };
/** Not a purchase that was paid: a bill, a credit note, an order or a delivery note has its own review. */
const OWN_REVIEW: ReadonlySet<string> = new Set(['BILL', 'CREDIT_NOTE', 'ORDER', 'DELIVERY_NOTE']);

export async function assignOne(deps: AssignDeps, u: UnassignedRecord, to: AssignTo): Promise<AssignOutcome> {
  const { store, organization, access } = deps.scope;
  if (u.kind === 'file') {
    if (to.kind !== 'CUSTOMER' || !('id' in to)) return refused('NOT_ALLOWED');
    const customer = await store.customers.getById(organization.id, to.id);
    if (!customer || customer.status !== 'ACTIVE') return refused('NOT_FOUND', 'CUSTOMER_NOT_FOUND');
    const placed = await store.attachments.placeOnCustomer(organization.id, u.record.id, customer.id);
    return placed ? filed('FILE', placed.id) : refused('CHANGED');
  }
  if (u.record.readStatus === 'PENDING' || u.record.aiReadStatus === 'PENDING') return refused('STILL_READING');
  if (to.kind === 'SUPPLIER' ? !access.receipts : !access.invoices || (u.kind === 'invoice' && u.record.billToYou)) return refused('NOT_ALLOWED');
  return to.kind === 'SUPPLIER' ? toSupplier(deps, u, to) : toCustomer(deps, u, to);
}

// ---- Money out ---------------------------------------------------------------

async function toSupplier(deps: AssignDeps, u: Exclude<UnassignedRecord, { kind: 'file' }>, to: Extract<AssignTo, { kind: 'SUPPLIER' }>): Promise<AssignOutcome> {
  const { scope, actor } = deps;
  const { store, organization, user, now } = scope;
  const chosen = 'id' in to ? await store.vendors.getById(organization.id, to.id) : null;
  if ('id' in to && !chosen) return refused('NOT_FOUND', 'SUPPLIER_NOT_FOUND');
  const said = factsOf(u);
  const party = await partyFor(store, organization.id, chosen, said, to);

  let receipt: ExpenseReceiptRecord;
  if (u.kind === 'invoice') {
    const moved = await moveInvoiceToReceipt({ store, storage: deps.storage }, { organization, userId: user.id, requestId: actor.requestId, now }, u.record);
    const made = await store.expenseReceipts.getById(organization.id, moved.receiptId);
    if (!made) return refused('CHANGED');
    receipt = made;
  } else receipt = u.record;

  // Who it is from is known now, so PARTY is never missing.
  const missing = receiptGaps(receipt).filter((m) => m !== 'PARTY');
  if (missing.length > 0 || OWN_REVIEW.has(receipt.documentKind ?? '') || receipt.supplierCreditId) {
    const kept = await store.expenseReceipts.setParty(organization.id, receipt.id, receipt.version, party);
    if (kept.kind !== 'updated') return refused('CHANGED');
    if (chosen) await learnSupplier(store, organization.id, chosen, party, said.name, now);
    return waiting(missing);
  }

  const s = receipt.suggested!;
  const currency = s.currency!.value as Currency;
  const categoryId = receipt.draft?.categoryId ?? s.categoryId?.value ?? (chosen ? await categoryForVendor(scope, chosen.id) : null);
  const body = {
    occurredOn: s.date!.value,
    amount: formatMoney({ minor: BigInt(s.totalMinor!.value), currency }),
    currency,
    vendor: party.name,
    vendorDetails: { ...(party.registrationNo ? { registrationNo: party.registrationNo } : {}), ...(party.phone ? { phone: party.phone } : {}) },
    ...(categoryId ? { categoryId } : {}),
    ...(receipt.draft?.customerId ? { customerId: receipt.draft.customerId } : {}),
  };
  try {
    const done = await approveReceipt({ store, organization, userId: user.id, requestId: actor.requestId, now, receiptId: receipt.id, body: body as never, pair: null, notices: deps.notices });
    const vendor = done.expense.vendorId ? await store.vendors.getById(organization.id, done.expense.vendorId) : null;
    if (vendor) await learnSupplier(store, organization.id, vendor, party, said.name, now);
    return filed('EXPENSE', done.expense.id);
  } catch (err) {
    const code = refusalCode(err);
    if (!code) throw err;
    // A file that changed kind on the way is a new row: it stays here too.
    if (u.kind === 'invoice') await store.expenseReceipts.setUnknown(organization.id, receipt.id, receipt.version, now);
    return refused('REFUSED', code);
  }
}

/** The supplier as the file will name it. A tax number read on the file goes with it only when no other supplier has that number. */
async function partyFor(store: LedgerStore, organizationId: string, chosen: VendorRecord | null, said: ReturnType<typeof factsOf>, to: Extract<AssignTo, { kind: 'SUPPLIER' }>): Promise<ReceiptParty> {
  if (!chosen) {
    const typed = to as { name: string; taxNumber?: string | null; phone?: string | null };
    return { name: typed.name, registrationNo: typed.taxNumber ?? null, phone: typed.phone ?? null };
  }
  if (chosen.registrationNo) return { name: chosen.canonicalName, registrationNo: chosen.registrationNo, phone: chosen.phone ?? said.phone };
  const owner = said.taxNumber ? await store.vendors.findByRegistration(organizationId, said.taxNumber) : null;
  return { name: chosen.canonicalName, registrationNo: owner ? null : said.taxNumber, phone: chosen.phone ?? said.phone };
}

/** AC6: what the file said about this supplier is remembered: the name it is written with, and the number and phone it lacked. */
async function learnSupplier(store: LedgerStore, organizationId: string, vendor: VendorRecord, party: ReceiptParty, readName: string | null, now: Date): Promise<void> {
  // A known name fills what is missing and overwrites nothing (`resolve`).
  await store.vendors.resolve({ organizationId, name: vendor.canonicalName, registrationNo: party.registrationNo ?? null, phone: party.phone ?? null, email: null }, now);
  if (readName) await store.vendors.learnName(organizationId, vendor.id, readName, now);
}

// ---- Money in ----------------------------------------------------------------

async function toCustomer(deps: AssignDeps, u: Exclude<UnassignedRecord, { kind: 'file' }>, to: Extract<AssignTo, { kind: 'CUSTOMER' }>): Promise<AssignOutcome> {
  const { scope, actor } = deps;
  const { store, organization, user, now } = scope;
  const newKey = 'id' in to ? null : JSON.stringify([to.name, to.taxNumber ?? null]);
  const customerId = 'id' in to ? to.id : deps.added.get(newKey!);
  const chosen = customerId ? await store.customers.getById(organization.id, customerId) : null;
  if (customerId && (!chosen || chosen.status !== 'ACTIVE')) return refused('NOT_FOUND', 'CUSTOMER_NOT_FOUND');
  const who = chosen ? { name: chosen.name, taxNumber: chosen.taxId } : { name: (to as { name: string }).name, taxNumber: (to as { taxNumber?: string | null }).taxNumber ?? null };

  let record: IncomeInvoiceRecord;
  let copiedClean = false;
  if (u.kind === 'receipt') {
    copiedClean = u.record.scanStatus === 'CLEAN';
    record = await receiptToInvoiceCopy({ store: deps.rawStore, storage: deps.storage, scanning: deps.scanning }, { organization, userId: user.id, now }, u.record, DOC_TYPES[u.record.documentKind ?? 'RECEIPT'] ?? 'UNKNOWN');
  } else record = u.record;

  const edited = mergedEdits(record.edited, { billedToName: who.name, billedToRegistrationNo: who.taxNumber });
  const named = { ...record, edited };
  const missing = invoiceGaps(named, effectiveFieldsOf(named));
  // Now that the customer is known, the copy may belong to something already in Income: a person chooses that in its review.
  const suggestion = missing.length === 0 ? await suggestionFor(store, named, todayFor(organization, now)) : null;
  if (missing.length > 0 || (suggestion && suggestion.action !== 'add')) {
    const saved = await store.incomeInvoices.saveEdited(organization.id, record.id, record.version, edited, now);
    if (saved.kind !== 'updated') return refused('CHANGED');
    const back = await store.incomeInvoices.setUnknown(organization.id, record.id, saved.record.version, null);
    return back.kind === 'updated' ? waiting(missing) : refused('CHANGED');
  }

  // A copy made a moment ago of a file that was checked is the same bytes; its own check follows (MUT-56).
  const ctx = await approvalContextOf(store, { organization, user, now, requestId: actor.requestId, batchKey: `${deps.batchKey}:${record.id}`, requireClean: deps.scanning && !copiedClean });
  const stay = async (code: string) => {
    if (u.kind === 'receipt') await store.incomeInvoices.setUnknown(organization.id, record.id, record.version, now);
    return refused('REFUSED', code);
  };
  try {
    const result = await approveItem(ctx, { id: record.id, action: 'add', customer: chosen ? { id: chosen.id } : { name: who.name, taxId: who.taxNumber } });
    if (result.status !== 'approved' || !result.entry) return await stay(result.reason ?? 'REFUSED');
    if (newKey && !chosen) {
      const made = (await store.incomeInvoices.getById(organization.id, record.id))?.outcome?.customerId;
      if (made) deps.added.set(newKey, made);
    }
    return filed(result.entry.kind === 'OWED' ? 'OWED' : 'RECEIVED', result.entry.id);
  } catch (err) {
    const code = refusalCode(err);
    if (code) return stay(code);
    throw err;
  }
}

/** The rule a file met, or null for a failure that is nobody's rule. One closed month never stops the other files. */
export function refusalCode(err: unknown): string | null {
  if (err instanceof PeriodClosed) return 'PERIOD_CLOSED';
  if (err instanceof LockConflict) return 'BUSY';
  if (!(err instanceof ApiError)) return null;
  const reason = (err.details as { reason?: unknown } | undefined)?.reason;
  return typeof reason === 'string' ? reason : err.code;
}
