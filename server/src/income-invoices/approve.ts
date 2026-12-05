import { createHash } from 'node:crypto';
import { ApiError } from '../errors.js';
import { addDays, type IsoDate } from '../dates.js';
import { dueDateForOwed, incomeMoneyDate, owedDueDate, pastMoneyDate } from '../income/compose.js';
import type { DealerType } from '../issuing/types.js';
import type { JurisdictionPack } from '../jurisdictions/index.js';
import { formatMoney, type Currency } from '../money.js';
import { checkCredit, splitCredit } from '../payments/credit.js';
import type {
  ApproveIncomeInvoicesResult,
  AuditEventInput,
  ExternalEntryKind,
  InboxApprovalCustomer,
  InboxApprovalItem,
  InboxApprovalMade,
  InboxApprovalWrite,
  InboxPaymentFields,
  InboxReceivableFields,
  IncomeInvoiceOutcome,
  IncomeInvoiceRecord,
  JsonObject,
  LedgerStore,
  Organization,
  PaymentMethod,
  UserLocale,
} from '../repositories/ports.js';
import { outstandingMinor } from '../serializers.js';
import { BP_SCALE, MAX_RATE_BASIS_POINTS, roundHalfUpDiv, type VatTreatment } from '../vat.js';
import { INCOME_INVOICE_APPROVED } from './audit.js';
import { dailyGroupOf, effectiveFieldsOf, mergedEdits, rateUnusualOf, type EditedFields, type EffectiveFields, type KnownDocType } from './fields.js';
import { foldName } from './match.js';

/**
 * MUT-507 slice 5 (ADR-448, plan: Approve): an inbox item, or a day's walk-in sales, made into income. Everything the
 * approval decides from what the document says (the amounts and their VAT, the dates, the client, the duplicate
 * number) is worked out here, before the store's one transaction re-checks the entry under its lock and writes it.
 * A refusal is per item (or per daily total): the batch goes on.
 */

/** The audit `origin` of the entries an approval makes. */
export const INVOICE_INBOX_ORIGIN = 'INVOICE_INBOX';
/** The stored capture source of a Received an approval makes. */
export const INVOICE_CAPTURE_SOURCE = 'invoice';
/** How many clients the name match reads (a profile's clients are few; bounded all the same). */
const CLIENT_SCAN_MAX = 2_000;

/** The walk-in client's name, in the language of the person whose first daily total creates it (Basel, 2026-12-05). */
export const WALK_IN_CUSTOMER_NAMES: Record<UserLocale, string> = { ar: 'زبائن نقديون', en: 'Walk-in customers', he: 'לקוחות מזדמנים' };
/** A credit note's reason on the credit (reason code OTHER, so the note is required): its label, then its number. */
const CREDIT_NOTE_LABELS: Record<UserLocale, string> = { ar: 'إشعار دائن', en: 'Credit note', he: 'הודעת זיכוי' };

export type ApproveAction = 'attach' | 'settle' | 'add' | 'credit' | 'skip';

export interface ApproveItemRequest {
  id: string;
  action: ApproveAction;
  entryKind?: ExternalEntryKind | undefined;
  entryId?: string | undefined;
  receivableId?: string | undefined;
  /** As PATCH's body: only the fields sent (a null clears one). */
  fields?: { [K in keyof EditedFields]?: EditedFields[K] | undefined } | undefined;
  customer?: { id: string } | { name: string; taxId?: string | null | undefined } | undefined;
  method?: PaymentMethod | undefined;
  allowDuplicate?: boolean | undefined;
}

export interface ApproveDailyRequest {
  ids: string[];
  day: IsoDate;
  currency: string;
  allowDuplicate?: boolean | undefined;
}

export interface ApproveEntryRef {
  kind: ExternalEntryKind;
  id: string;
}

export interface ApproveItemResult {
  id: string;
  status: 'approved' | 'refused' | 'skipped';
  reason: string | null;
  outcome: IncomeInvoiceOutcome | null;
  entry: ApproveEntryRef | null;
  differenceMinor: string | null;
  outstandingMinor: string | null;
  details?: JsonObject;
}

export interface ApprovalContext {
  store: LedgerStore;
  organization: Organization;
  userId: string;
  locale: UserLocale;
  now: Date;
  today: IsoDate;
  requestId: string | null;
  /** The request's Idempotency-Key: each Received is recorded under a key derived from it and the item. */
  batchKey: string;
  /** Files are scanned on this server: only a CLEAN one is approved. */
  requireClean: boolean;
  issuer: { paymentTermsDays: number | null; dealerType: DealerType | null };
  /** The issuer's jurisdiction pack (`issuerPackOf`): how a registration number is read. */
  pack: JurisdictionPack;
  /** Numbers approved earlier in this request (a credit note leaves no link to find them by). */
  numbersSeen: Map<string, ApproveEntryRef | null>;
}

/** Thrown while an approval is worked out: that item (or daily total) is refused, nothing written. */
class Refusal extends Error {
  constructor(
    readonly reason: string,
    readonly details?: JsonObject,
    readonly entry: ApproveEntryRef | null = null,
  ) {
    super(reason);
  }
}

const refusedResult = (id: string, reason: string, details?: JsonObject, entry: ApproveEntryRef | null = null): ApproveItemResult => ({
  id,
  status: 'refused',
  reason,
  outcome: null,
  entry,
  differenceMinor: null,
  outstandingMinor: null,
  ...(details ? { details } : {}),
});

/** The entry an outcome stands on: an Owed (add, daily, credit, attach to an Owed) or a Received (settle, attach to one). */
export function entryOfOutcome(outcome: IncomeInvoiceOutcome | null): ApproveEntryRef | null {
  if (!outcome) return null;
  if (outcome.action === 'settle' && outcome.paymentId) return { kind: 'RECEIVED', id: outcome.paymentId };
  if (outcome.receivableId) return { kind: 'OWED', id: outcome.receivableId };
  if (outcome.paymentId) return { kind: 'RECEIVED', id: outcome.paymentId };
  return null;
}

const approvedBefore = (id: string, outcome: IncomeInvoiceOutcome | null): ApproveItemResult => ({ id, status: 'approved', reason: null, outcome, entry: entryOfOutcome(outcome), differenceMinor: null, outstandingMinor: null });

/** The key a Received of this approval is recorded under (`clientRequestKey`, 64 characters): a retry never records two. */
export function approvalPaymentKey(batchKey: string, organizationId: string, ids: readonly string[]): string {
  return createHash('sha256').update(`income-invoice\u0000${batchKey}\u0000${organizationId}\u0000${[...ids].sort().join(',')}`).digest('hex');
}

// ---- What the document says, as the approval reads it ------------------------------------------------------------

function need<T>(value: T | null, field: string): T {
  if (value === null || value === '') throw new Refusal('FIELD_MISSING', { field });
  return value;
}

const minorOf = (raw: string | null): bigint | null => (raw !== null && /^\d+$/.test(raw) ? BigInt(raw) : null);

interface DocumentMoney {
  currency: string;
  grossMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  vatRateBasisPoints: number;
}

/** The gross the document states (positive). */
function grossOf(f: EffectiveFields): bigint {
  const gross = minorOf(need(f.grossMinor, 'grossMinor'));
  if (gross === null || gross <= 0n) throw new Refusal('AMOUNT_INVALID', { field: 'grossMinor' });
  return gross;
}

/**
 * ADR-448 decision 5: the net, VAT and rate the document states. Neither net nor VAT read: no VAT. One of them: the
 * other from the gross. Net + VAT must be the gross (AMOUNTS_DONT_ADD_UP). The rate is the one stated, else worked out
 * from net and VAT. A rate the reader flagged unusual (decision 10) is taken only once the person set it, or the VAT is 0.
 */
function documentMoney(f: EffectiveFields, record: IncomeInvoiceRecord, edited: EditedFields): DocumentMoney {
  const currency = need(f.currency, 'currency');
  const grossMinor = grossOf(f);
  let netMinor = minorOf(f.netMinor);
  let vatMinor = minorOf(f.vatMinor);
  if (netMinor === null && vatMinor === null) [netMinor, vatMinor] = [grossMinor, 0n];
  else if (netMinor === null) netMinor = grossMinor - vatMinor!;
  else if (vatMinor === null) vatMinor = grossMinor - netMinor;
  if (netMinor < 0n || vatMinor! < 0n || netMinor + vatMinor! !== grossMinor) {
    throw new Refusal('AMOUNTS_DONT_ADD_UP', { netMinor: netMinor.toString(), vatMinor: String(vatMinor), grossMinor: grossMinor.toString() });
  }
  const vat = vatMinor!;
  if (vat === 0n) return { currency, grossMinor, netMinor, vatMinor: 0n, vatRateBasisPoints: 0 };
  if (netMinor === 0n && f.vatRateBasisPoints === null) throw new Refusal('AMOUNTS_DONT_ADD_UP', { netMinor: '0', vatMinor: vat.toString(), grossMinor: grossMinor.toString() });
  const rate = f.vatRateBasisPoints ?? Number(roundHalfUpDiv(vat * BP_SCALE, netMinor));
  if (!Number.isInteger(rate) || rate <= 0 || rate > MAX_RATE_BASIS_POINTS) throw new Refusal('RATE_INVALID', { vatRateBasisPoints: rate });
  if (rateUnusualOf(record) && !Object.hasOwn(edited, 'vatRateBasisPoints')) throw new Refusal('RATE_UNCONFIRMED', { vatRateBasisPoints: rate });
  return { currency, grossMinor, netMinor, vatMinor: vat, vatRateBasisPoints: rate };
}

/** STANDARD_RATED with VAT; without, an exempt dealer's sale is EXEMPT, anything else OUT_OF_SCOPE. */
function treatmentOf(vatMinor: bigint, dealerType: DealerType | null): VatTreatment {
  if (vatMinor > 0n) return 'STANDARD_RATED';
  return dealerType === 'EXEMPT' ? 'EXEMPT' : 'OUT_OF_SCOPE';
}

/** Decision: a tax invoice's due date is the document's; else the issuer's payment terms from its date; else EOM_15. */
function dueDateOf(f: EffectiveFields, postingDate: IsoDate, ctx: ApprovalContext): IsoDate {
  if (f.dueDate) return refusing(() => owedDueDate(f.dueDate!, postingDate, ctx.today), 'dueDate');
  if (ctx.issuer.paymentTermsDays !== null && ctx.issuer.paymentTermsDays > 0) return addDays(postingDate, ctx.issuer.paymentTermsDays);
  return dueDateForOwed(postingDate, undefined);
}

/** A route-style validation (an ApiError) as this item's refusal, with its reason and field. */
function refusing<T>(work: () => T, field: string): T {
  try {
    return work();
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    const details = (err.details ?? {}) as JsonObject;
    throw new Refusal(String(details.reason ?? err.code), { ...details, field: (details.field as string | undefined) ?? field });
  }
}

const moneyDate = (raw: string, kind: 'received' | 'owed', ctx: ApprovalContext) => refusing(() => incomeMoneyDate(raw, kind, ctx.today, 'documentDate'), 'documentDate');

// ---- The client ---------------------------------------------------------------------------------------------------

/**
 * Plan (Approve, client resolution): the request's client (an id, or a name and registration number to create); else
 * the profile's client with the registration number read; else its one client whose folded name is the one read;
 * else a new client with what was read. An Owed needs a client (CUSTOMER_REQUIRED_FOR_OWED).
 */
async function clientFor(ctx: ApprovalContext, requested: ApproveItemRequest['customer'], f: EffectiveFields): Promise<InboxApprovalCustomer> {
  const { pack } = ctx;
  const normalized = (raw: string | null | undefined): string | null => {
    if (!raw?.trim()) return null;
    const taxId = pack.taxId.normalize(raw);
    if (!taxId) throw new Refusal('TAX_ID_INVALID', { field: 'taxId' });
    return taxId;
  };
  const created = (name: string, taxId: string | null): InboxApprovalCustomer => ({ kind: 'new', customer: { name: name.trim(), email: null, phone: null, notes: null, taxId } });
  if (requested && 'id' in requested) return { kind: 'existing', customerId: requested.id };
  if (requested) return created(requested.name, normalized(requested.taxId));

  // What was read: a registration number that isn't one (a misread) finds nothing and is not stored.
  const registration = f.billedToRegistrationNo ? pack.taxId.normalize(f.billedToRegistrationNo) : null;
  if (registration) {
    const byTaxId = await ctx.store.customers.findByTaxId(ctx.organization.id, registration);
    if (byTaxId) return { kind: 'existing', customerId: byTaxId.id };
  }
  const name = f.billedToName?.trim() ?? '';
  if (!name) throw new Refusal('CUSTOMER_REQUIRED_FOR_OWED');
  const folded = foldName(name);
  const hits = (await activeClients(ctx)).filter((c) => foldName(c.name) === folded && !(registration && c.taxId && c.taxId !== registration));
  if (hits.length === 1) return { kind: 'existing', customerId: hits[0]!.id };
  return created(name, registration);
}

async function activeClients(ctx: ApprovalContext): Promise<Array<{ id: string; name: string; taxId: string | null }>> {
  const all: Array<{ id: string; name: string; taxId: string | null }> = [];
  let cursor: Parameters<LedgerStore['customers']['list']>[2]['cursor'] = null;
  do {
    const page = await ctx.store.customers.list(ctx.organization.id, { status: 'ACTIVE' }, { limit: 200, cursor });
    all.push(...page.items.map((c) => ({ id: c.id, name: c.name, taxId: c.taxId ?? null })));
    cursor = page.nextCursor;
  } while (cursor && all.length < CLIENT_SCAN_MAX);
  return all;
}

// ---- Duplicates -----------------------------------------------------------------------------------------------------

/** Plan (duplicate guard): a live link with the number on the profile, or an earlier approval of this request. */
async function assertNewNumber(ctx: ApprovalContext, number: string, allowDuplicate: boolean | undefined): Promise<void> {
  if (allowDuplicate) return;
  if (ctx.numbersSeen.has(number)) throw new Refusal('DOCUMENT_NUMBER_EXISTS', { number }, ctx.numbersSeen.get(number) ?? null);
  const facts = await ctx.store.incomeInvoices.matchFacts(ctx.organization.id, { number, receivableIds: [], paymentIds: [], customerIds: [] });
  if (facts.sameNumber) throw new Refusal('DOCUMENT_NUMBER_EXISTS', { number }, { kind: facts.sameNumber.entryKind, id: facts.sameNumber.entryId });
}

// ---- One item ---------------------------------------------------------------------------------------------------------

const PAID_TYPES: ReadonlySet<KnownDocType> = new Set(['INVOICE_RECEIPT', 'RECEIPT']);

function docTypeFor(action: ApproveAction, docType: KnownDocType | null, entryKind?: ExternalEntryKind): KnownDocType | null {
  const allowed: Record<Exclude<ApproveAction, 'skip'>, ReadonlySet<KnownDocType | null>> = {
    attach: new Set<KnownDocType | null>(entryKind === 'OWED' ? ['TAX_INVOICE', 'INVOICE_RECEIPT', null] : ['INVOICE_RECEIPT', 'RECEIPT', 'DAILY_SUMMARY', 'TAX_INVOICE', null]),
    settle: new Set<KnownDocType | null>(['RECEIPT']),
    add: new Set<KnownDocType | null>(['TAX_INVOICE', 'INVOICE_RECEIPT', 'RECEIPT']),
    credit: new Set<KnownDocType | null>(['CREDIT_NOTE']),
  };
  if (action === 'skip' || !allowed[action].has(docType)) throw new Refusal('WRONG_DOC_TYPE', { docType });
  return docType;
}

function paymentFields(ctx: ApprovalContext, ids: readonly string[], money: { currency: string; amountMinor: bigint }, receivedOn: IsoDate, method: PaymentMethod | undefined): InboxPaymentFields {
  return {
    currency: money.currency,
    amountMinor: money.amountMinor,
    receivedOn,
    method: method ?? 'CASH',
    notes: null,
    requestId: ctx.requestId,
    createdByUserId: ctx.userId,
    captureSource: INVOICE_CAPTURE_SOURCE,
    clientRequestKey: approvalPaymentKey(ctx.batchKey, ctx.organization.id, ids),
  };
}

function receivableFields(ctx: ApprovalContext, money: DocumentMoney, postingDate: IsoDate, dueDate: IsoDate): InboxReceivableFields {
  return {
    projectId: null,
    currency: money.currency,
    netMinor: money.netMinor,
    vatMinor: money.vatMinor,
    grossMinor: money.grossMinor,
    vatTreatment: treatmentOf(money.vatMinor, ctx.issuer.dealerType),
    vatRateBasisPoints: money.vatRateBasisPoints,
    title: null,
    dueDate,
    postingDate,
    postedAt: ctx.now,
    createdByUserId: ctx.userId,
    requestId: ctx.requestId,
  };
}

interface Prepared {
  items: InboxApprovalItem[];
  write: InboxApprovalWrite;
  /** For the audit of the entries and the answer. */
  amount: { currency: string; minor: bigint };
  number: string;
}

async function prepareItem(ctx: ApprovalContext, req: ApproveItemRequest, record: IncomeInvoiceRecord): Promise<Prepared> {
  if (record.billToYou) throw new Refusal('BILL_TO_YOU');
  const edited = req.fields ? mergedEdits(record.edited, req.fields as EditedFields) : undefined;
  const editedFields = (edited ?? record.edited ?? {}) as EditedFields;
  const f = effectiveFieldsOf({ ...record, edited: edited ?? record.edited });
  const number = need(f.number, 'number').trim();
  const documentDate = need(f.documentDate, 'documentDate');
  const currency = need(f.currency, 'currency');
  const docType = docTypeFor(req.action, f.docType, req.entryKind);
  const item: InboxApprovalItem = { invoiceId: record.id, number, documentDate, docType, ...(edited ? { edited } : {}) };
  const done = (write: InboxApprovalWrite, minor: bigint): Prepared => ({ items: [item], write, amount: { currency, minor }, number });

  switch (req.action) {
    case 'attach': {
      const gross = grossOf(f);
      await assertNewNumber(ctx, number, req.allowDuplicate);
      return done({ action: 'attach', entryKind: req.entryKind!, entryId: req.entryId!, currency }, gross);
    }
    case 'settle': {
      const gross = grossOf(f);
      await assertNewNumber(ctx, number, req.allowDuplicate);
      const receivedOn = moneyDate(documentDate, 'received', ctx);
      return done({ action: 'settle', receivableId: req.receivableId!, payment: paymentFields(ctx, [record.id], { currency, amountMinor: gross }, receivedOn, req.method) }, gross);
    }
    case 'credit': {
      const gross = grossOf(f);
      if (!req.allowDuplicate && ctx.numbersSeen.has(number)) throw new Refusal('DOCUMENT_NUMBER_EXISTS', { number }, ctx.numbersSeen.get(number) ?? null);
      const owed = await ctx.store.receivables.getById(ctx.organization.id, req.receivableId!);
      if (!owed || owed.origin !== 'ADJUSTMENT') throw new Refusal('ENTRY_NOT_FOUND');
      if (owed.currency !== currency) throw new Refusal('CURRENCY_MISMATCH');
      const check = checkCredit({ amountMinor: gross, outstandingMinor: outstandingMinor(owed), status: owed.status });
      if (!check.ok) throw new Refusal(check.reason, check.outstandingMinor !== undefined ? { outstandingMinor: check.outstandingMinor.toString() } : undefined);
      const split = splitCredit({ amountMinor: gross, treatment: owed.vatTreatment, rateBasisPoints: owed.vatRateBasisPoints });
      const effectiveDate = refusing(() => pastMoneyDate(documentDate, ctx.today, 'documentDate'), 'documentDate');
      const reason = `${CREDIT_NOTE_LABELS[ctx.locale]} ${number}`;
      return done({ action: 'credit', receivableId: owed.id, currency, credit: { ...split, reason, reasonCode: 'OTHER', effectiveDate, requestId: ctx.requestId } }, gross);
    }
    case 'add': {
      const money = documentMoney(f, record, editedFields);
      await assertNewNumber(ctx, number, req.allowDuplicate);
      const paid = PAID_TYPES.has(docType!);
      const postingDate = moneyDate(documentDate, paid ? 'received' : 'owed', ctx);
      const dueDate = paid ? postingDate : dueDateOf(f, postingDate, ctx);
      const customer = await clientFor(ctx, req.customer, f);
      const payment = paid ? paymentFields(ctx, [record.id], { currency, amountMinor: money.grossMinor }, postingDate, req.method) : null;
      return done({ action: 'add', customer, receivable: receivableFields(ctx, money, postingDate, dueDate), payment }, money.grossMinor);
    }
    case 'skip':
      throw new Error('unreachable: skip is answered before');
  }
}

/** The audit of one approval, written in its transaction: the items, the client it created, the entries it made. */
function auditOf(ctx: ApprovalContext, prepared: Prepared): (made: InboxApprovalMade) => AuditEventInput[] {
  const base = { organizationId: ctx.organization.id, actorType: 'USER' as const, actorId: ctx.userId, requestId: ctx.requestId };
  const ids = prepared.items.map((i) => i.invoiceId);
  const from: JsonObject = { origin: INVOICE_INBOX_ORIGIN, ...(ids.length === 1 ? { incomeInvoiceId: ids[0]! } : { incomeInvoiceIds: ids }) };
  const amount = formatMoney({ minor: prepared.amount.minor, currency: prepared.amount.currency as Currency });
  return (made) => {
    const o = made.outcome;
    const outcomeIds: JsonObject = Object.fromEntries(Object.entries(o).filter(([key]) => key !== 'action'));
    const events: AuditEventInput[] = ids.map((id) => ({ ...base, action: INCOME_INVOICE_APPROVED, entityType: 'income_invoice', entityId: id, metadata: { action: o.action, ...outcomeIds } }));
    if (made.createdCustomerId) events.push({ ...base, action: 'customer.created', entityType: 'customer', entityId: made.createdCustomerId, metadata: { ...from } });
    const money = { amount, currency: prepared.amount.currency, customerId: o.customerId ?? null, projectId: null };
    if ((o.action === 'add' || o.action === 'daily') && o.receivableId) events.push({ ...base, action: 'income.owed', entityType: 'receivable', entityId: o.receivableId, metadata: { ...money, ...from } });
    if ((o.action === 'add' || o.action === 'daily' || o.action === 'settle') && o.paymentId) {
      events.push({ ...base, action: 'income.received', entityType: 'payment', entityId: o.paymentId, metadata: { ...money, ...from, captureSource: INVOICE_CAPTURE_SOURCE, ...(o.action === 'settle' ? { receivableId: o.receivableId ?? null } : {}) } });
    }
    if (o.action === 'credit' && o.receivableId && prepared.write.action === 'credit') {
      events.push({ ...base, action: 'receivable.credited', entityType: 'receivable', entityId: o.receivableId, metadata: { creditId: o.creditId ?? null, amount, reason: prepared.write.credit.reason, reasonCode: 'OTHER', ...from } });
    }
    return events;
  };
}

/** The store's answer as each item's result; an attach also says how the document and the entry compare. */
async function resultsOf(ctx: ApprovalContext, ids: readonly string[], prepared: Prepared, answer: ApproveIncomeInvoicesResult): Promise<ApproveItemResult[]> {
  if (answer.kind === 'refused') return ids.map((id) => refusedResult(id, answer.reason, answer.details));
  const outcome = answer.kind === 'approved' ? answer.made.outcome : answer.outcome;
  if (answer.kind === 'approved') for (const item of prepared.items) ctx.numbersSeen.set(item.number, entryOfOutcome(outcome));
  const entry = entryOfOutcome(outcome);
  let compared: Pick<ApproveItemResult, 'differenceMinor' | 'outstandingMinor'> = { differenceMinor: null, outstandingMinor: null };
  if (answer.kind === 'approved' && prepared.write.action === 'attach' && entry) compared = await comparedWith(ctx, entry, prepared.amount.minor);
  return ids.map((id) => ({ id, status: 'approved', reason: null, outcome, entry, ...compared }));
}

async function comparedWith(ctx: ApprovalContext, entry: ApproveEntryRef, documentMinor: bigint): Promise<Pick<ApproveItemResult, 'differenceMinor' | 'outstandingMinor'>> {
  if (entry.kind === 'OWED') {
    const owed = await ctx.store.receivables.getById(ctx.organization.id, entry.id);
    return owed ? { differenceMinor: (documentMinor - owed.grossMinor).toString(), outstandingMinor: outstandingMinor(owed).toString() } : { differenceMinor: null, outstandingMinor: null };
  }
  const payment = await ctx.store.payments.getById(ctx.organization.id, entry.id);
  return payment ? { differenceMinor: (documentMinor - payment.amountMinor).toString(), outstandingMinor: (payment.amountMinor - payment.allocatedMinor).toString() } : { differenceMinor: null, outstandingMinor: null };
}

/** One request item: answered from its state, refused, or approved in its own transaction. */
export async function approveItem(ctx: ApprovalContext, req: ApproveItemRequest): Promise<ApproveItemResult> {
  const record = await ctx.store.incomeInvoices.getById(ctx.organization.id, req.id);
  if (!record || record.status === 'PENDING_UPLOAD') return refusedResult(req.id, 'NOT_FOUND');
  if (record.status === 'APPROVED') return approvedBefore(req.id, record.outcome);
  if (record.status !== 'TO_REVIEW') return refusedResult(req.id, 'NOT_REVIEWABLE', { status: record.status });
  if (req.action === 'skip') return { id: req.id, status: 'skipped', reason: null, outcome: null, entry: null, differenceMinor: null, outstandingMinor: null };
  let prepared: Prepared;
  try {
    prepared = await prepareItem(ctx, req, record);
  } catch (err) {
    if (err instanceof Refusal) return refusedResult(req.id, err.reason, err.details, err.entry);
    throw err;
  }
  const answer = await ctx.store.incomeInvoiceApprovals.approve({
    organizationId: ctx.organization.id,
    userId: ctx.userId,
    at: ctx.now,
    requestId: ctx.requestId,
    items: prepared.items,
    write: prepared.write,
    requireClean: ctx.requireClean,
    audit: auditOf(ctx, prepared),
  });
  return (await resultsOf(ctx, [req.id], prepared, answer))[0]!;
}

// ---- A day's walk-in sales ----------------------------------------------------------------------------------------

/**
 * Decision 7 (Basel, 2026-12-05): a day's walk-in sales of one currency, its receipts or its one Z report, as one paid
 * Owed with the day's summed net, VAT and gross under the walk-in client, one `part` link per original on each entry.
 * Anything else in the group (another day, currency, a named client, a Z report with receipts) refuses the group.
 */
async function prepareDaily(ctx: ApprovalContext, group: ApproveDailyRequest, records: readonly IncomeInvoiceRecord[]): Promise<Prepared> {
  const key = `daily:${group.day}:${group.currency}`;
  const summaries = records.filter((r) => effectiveFieldsOf(r).docType === 'DAILY_SUMMARY');
  const grouped = records.every((r) => dailyGroupOf(r) === key) && (summaries.length === 0 || records.length === 1);
  if (!grouped) throw new Refusal('MIXED_DAILY_GROUP', { key });
  for (const r of records) if (r.billToYou) throw new Refusal('BILL_TO_YOU', { invoiceId: r.id });

  const items: InboxApprovalItem[] = [];
  const total = { currency: group.currency, grossMinor: 0n, netMinor: 0n, vatMinor: 0n };
  const rates = new Set<number>();
  const numbers = new Set<string>();
  for (const r of records) {
    const f = effectiveFieldsOf(r);
    const number = need(f.number, 'number').trim();
    const money = documentMoney(f, r, (r.edited ?? {}) as EditedFields);
    if (!group.allowDuplicate && numbers.has(number)) throw new Refusal('DOCUMENT_NUMBER_EXISTS', { number, invoiceId: r.id });
    numbers.add(number);
    await assertNewNumber(ctx, number, group.allowDuplicate);
    total.grossMinor += money.grossMinor;
    total.netMinor += money.netMinor;
    total.vatMinor += money.vatMinor;
    if (money.vatMinor > 0n) rates.add(money.vatRateBasisPoints);
    items.push({ invoiceId: r.id, number, documentDate: group.day, docType: f.docType });
  }
  const rate = total.vatMinor === 0n ? 0 : rates.size === 1 ? [...rates][0]! : Number(roundHalfUpDiv(total.vatMinor * BP_SCALE, total.netMinor));
  const day = moneyDate(group.day, 'received', ctx);
  const money: DocumentMoney = { ...total, vatRateBasisPoints: rate };
  const write: InboxApprovalWrite = {
    action: 'daily',
    customer: { kind: 'walk_in', name: WALK_IN_CUSTOMER_NAMES[ctx.locale] },
    receivable: receivableFields(ctx, money, day, day),
    payment: paymentFields(ctx, records.map((r) => r.id), { currency: group.currency, amountMinor: total.grossMinor }, day, 'CASH'),
  };
  return { items, write, amount: { currency: group.currency, minor: total.grossMinor }, number: items[0]!.number };
}

/** One daily total: every id answered alike (one transaction: all approved or none). */
export async function approveDaily(ctx: ApprovalContext, group: ApproveDailyRequest): Promise<ApproveItemResult[]> {
  const ids = [...new Set(group.ids)];
  const records: IncomeInvoiceRecord[] = [];
  for (const id of ids) {
    const record = await ctx.store.incomeInvoices.getById(ctx.organization.id, id);
    if (!record || record.status === 'PENDING_UPLOAD') return ids.map((x) => refusedResult(x, 'NOT_FOUND', { invoiceId: id }));
    records.push(record);
  }
  const approved = records.filter((r) => r.status === 'APPROVED');
  if (approved.length === records.length) return records.map((r) => approvedBefore(r.id, r.outcome));
  const blocked = records.find((r) => r.status !== 'TO_REVIEW');
  if (blocked) return ids.map((x) => refusedResult(x, 'NOT_REVIEWABLE', { invoiceId: blocked.id, status: blocked.status }));
  let prepared: Prepared;
  try {
    prepared = await prepareDaily(ctx, group, records);
  } catch (err) {
    if (err instanceof Refusal) return ids.map((x) => refusedResult(x, err.reason, err.details, err.entry));
    throw err;
  }
  const answer = await ctx.store.incomeInvoiceApprovals.approve({
    organizationId: ctx.organization.id,
    userId: ctx.userId,
    at: ctx.now,
    requestId: ctx.requestId,
    items: prepared.items,
    write: prepared.write,
    requireClean: ctx.requireClean,
    audit: auditOf(ctx, prepared),
  });
  return resultsOf(ctx, ids, prepared, answer);
}
