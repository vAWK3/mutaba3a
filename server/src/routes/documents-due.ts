import { createHash } from 'node:crypto';
import { featureOn } from '../feature-grants.js';
import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, type AppEnv } from '../auth/middleware.js';
import { assertWithholdingOn } from '../jurisdictions/offered.js';
import { ApiError } from '../errors.js';
import type { PlanLimitDetails } from '../billing/plan-limit.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { olderThan, preferenceOf, type DocumentsDueInput, type DueItem } from '../issuing/documents-due.js';
import { attemptOfIssue, nextStepFor, paymentAttempt, type NextAttemptRecord } from '../issuing/next-step-store.js';
import { nextStepAfterIssueItem } from '../issuing/next-step.js';
import { documentsDueOf, issuerPackOf, toIssueListOf } from '../issuing/issuer-pack.js';
import { DEFAULT_LINE_DESCRIPTION, DOCUMENT_LANGUAGES, type DocumentLanguage } from '../issuing/labels.js';
import { formatMoney, type Currency } from '../money.js';
import { parseAmount, todayFor, validationError } from '../agreements/compose.js';
import type { IssuingAccess } from './issuing.js';
import { receivableBackingState, type IncomeBackingState } from '../income/amount-backing.js';
import { isWorkableCharge, owedIssueLine, pastMoneyDate } from '../income/compose.js';
import { outstandingMinor, serializeAllocation, serializeIssuedDocument, serializePayment, serializeReceivable } from '../serializers.js';
import type { IssuedDocumentRecord, JsonObject, LedgerStore, NotForInvoiceItem, Organization, ReceivableRecord } from '../repositories/ports.js';
import type { IssueDocumentRequestSchema ,
  SettleReceivableRequestSchema} from '../schemas.js';
import {
  DocumentsDueCountSchema,
  DocumentsDueQuerySchema,
  DocumentsDueSchema,
  IfMatchHeaderSchema,
  IssueDueRequestSchema,
  IssueDueResultSchema,
  NotForInvoiceEntrySchema,
  NotForInvoiceRequestSchema,
  NotForInvoiceResultSchema,
  SetNotForInvoiceRequestSchema,
  SettleAndIssueRequestSchema,
  SettleAndIssueResponseSchema,
  SettleBatchRequestSchema,
  SettleBatchResponseSchema,
  ApplyPaymentRequestSchema,
  ApplyPaymentResponseSchema,
} from '../schemas.js';
import { applyReceived, settleOwed, settleOwedBatch, settledBefore } from './receivables.js';
import { repeatDueOf, serializeRepeatDue, type RepeatDueItem } from './repeat-schedules.js';
import { holdIsFor } from '../issuing/allocation-hold.js';
import type { AllocationHoldRecord } from '../repositories/ports.js';
import { hasScope } from '../auth/scopes.js';
import { sessionAuth } from '../auth/middleware.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse } from './shared.js';

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

/**
 * MUT-660 (ADR-270): documents due per client. The list and its count are derived on each read (`documentsDue`);
 * Issue all goes through the same single issue as POST /v1/issued-documents, one document per item, in sequence.
 * Same gate as every issuing route: 404 unless invoicing is on; writes are the owner's.
 */

type IssueRequest = z.infer<typeof IssueDocumentRequestSchema>;
type EntryKind = 'owed' | 'received';
const ReceivableParamSchema = z.object({ receivableId: z.string().uuid() });
const PaymentParamSchema = z.object({ paymentId: z.string().uuid() });

export interface DocumentsDueDeps {
  store: LedgerStore;
  issuingProfile: (c: Context<AppEnv>, access: IssuingAccess) => Promise<Organization>;
  issueOne: (c: Context<AppEnv>, organization: Organization, body: IssueRequest, requestKey: string) => Promise<{ document: IssuedDocumentRecord; created: boolean }>;
  audit: (c: Context<AppEnv>, action: string, entityType: string, entityId: string, metadata?: JsonObject) => Promise<unknown>;
}

/** Issue all: at most this many documents per call (each one may ask the Tax Authority for a number, MUT-572). */
export const ISSUE_ALL_MAX = 25;

/** One entry's answer in a settled batch or an applied payment (`issues[]`). */
type BatchIssue = { receivableId: string; status: 'issued' | 'not_requested' | 'not_due' | 'held' | 'failed'; reason: string | null; document: ReturnType<typeof serializeIssuedDocument> | null; heldKey?: string | null };

/** MUT-2004: the held issue's key on a 409 ALLOCATION_HELD (null on any other refusal). */
const heldKeyOf = (err: ApiError): string | null => {
  const details = err.details as { reason?: unknown; heldKey?: unknown } | undefined;
  return details?.reason === 'ALLOCATION_HELD' && typeof details.heldKey === 'string' ? details.heldKey : null;
};

/** MUT-2004: an item's open hold, the newest one of its entry (and share); null when none. `holds` are newest first. */
const openHoldOf = (holds: readonly AllocationHoldRecord[], item: Pick<DueItem, 'entry' | 'shareOf'>): AllocationHoldRecord | null =>
  holds.find((h) => holdIsFor(h, { kind: apiKind(item.entry.kind), id: item.entry.id, shareOf: item.shareOf ?? null })) ?? null;

/** A row of either view: a due document, or (not-for-invoice view, kind null) an entry marked not for invoice. */
type ViewItem = Omit<DueItem, 'kind'> & { kind: DueItem['kind'] | null };

const storeKind = (kind: EntryKind): NotForInvoiceItem['kind'] => (kind === 'owed' ? 'receivable' : 'payment');
const apiKind = (kind: NotForInvoiceItem['kind']): EntryKind => (kind === 'receivable' ? 'owed' : 'received');

export function notForInvoiceItems(inputs: DocumentsDueInput): ViewItem[] {
  const owed = inputs.receivables
    .filter((r) => r.notForInvoice && !r.deleted && r.origin !== 'ISSUED_DOCUMENT')
    .map((r): ViewItem => ({ kind: null, entry: { kind: 'receivable', id: r.id, number: r.number }, customerId: r.customerId, amountMinor: r.grossMinor - r.creditedMinor, currency: r.currency, date: r.postingDate, issuable: false, linkOnly: false }));
  const received = inputs.payments
    .filter((p) => p.notForInvoice)
    .map((p): ViewItem => ({ kind: null, entry: { kind: 'payment', id: p.id, number: p.number }, customerId: p.customerId, amountMinor: p.amountMinor, currency: p.currency, date: p.receivedOn, issuable: false, linkOnly: false }));
  return [...owed, ...received].sort((a, b) => (a.customerId ?? '￿').localeCompare(b.customerId ?? '￿') || a.date.localeCompare(b.date));
}

/** MUT-2077: where an item's money stands: an Owed's state and what is left of its gross; a Received is Collected. */
export interface DueBacking {
  state: IncomeBackingState;
  remainingMinor: bigint | null;
  grossMinor: bigint | null;
}

/** One batched read for the page's Owed (never one per row); a Received needs none. */
async function dueBackingsOf(store: LedgerStore, organizationId: string, items: readonly ViewItem[]): Promise<Map<string, DueBacking>> {
  const owedIds = [...new Set(items.filter((i) => i.kind && i.entry.kind === 'receivable').map((i) => i.entry.id))];
  const records = owedIds.length ? await store.receivables.getByIds(organizationId, owedIds) : [];
  const out = new Map<string, DueBacking>();
  for (const r of records) out.set(r.id, { state: receivableBackingState(r), remainingMinor: outstandingMinor(r), grossMinor: r.grossMinor });
  for (const i of items) if (i.kind && i.entry.kind === 'payment') out.set(i.entry.id, { state: 'COLLECTED', remainingMinor: null, grossMinor: null });
  return out;
}

function serializeItem(i: ViewItem, action: 'ISSUE' | 'ATTACH' = 'ISSUE', hold: AllocationHoldRecord | null = null, backing: DueBacking | null = null) {
  return {
    kind: i.kind,
    entry: { kind: apiKind(i.entry.kind), id: i.entry.id, number: i.entry.number },
    customerId: i.customerId,
    amount: formatMoney({ minor: i.amountMinor, currency: i.currency as Currency }),
    currency: i.currency as Currency,
    date: i.date,
    issuable: i.issuable,
    action,
    reason: i.reason ?? null,
    appliesToDocumentId: i.appliesToDocumentId ?? null,
    shareOf: i.shareOf ?? null,
    // MUT-1956 (S3b): a private sale (Skip already pressed), issued with no customer.
    ...(i.privateSale ? { privateSale: true } : {}),
    hold: hold ? { heldKey: hold.requestKey, status: hold.status as 'HELD' | 'REVIEW_REQUESTED' | 'CONTINUE_APPROVED' } : null,
    ...(backing
      ? {
          backing: {
            state: backing.state,
            remaining: backing.remainingMinor === null ? null : formatMoney({ minor: backing.remainingMinor, currency: i.currency as Currency }),
            gross: backing.grossMinor === null ? null : formatMoney({ minor: backing.grossMinor, currency: i.currency as Currency }),
          },
        }
      : {}),
  };
}

/** MUT-2004: `holds` are the open holds of the listed entries (none in the not-for-invoice view); `issueAll` is what Issue all would issue as sent. */
function grouped(items: readonly ViewItem[], action: 'ISSUE' | 'ATTACH' = 'ISSUE', holds: readonly AllocationHoldRecord[] = [], backings: ReadonlyMap<string, DueBacking> = new Map()) {
  // MUT-1956 (S3b): private sales are their own group (customerId null, privateSale true), apart from No client.
  const groups = new Map<string, { customerId: string | null; privateSale: boolean; list: ViewItem[] }>();
  for (const i of items) {
    const privateSale = i.customerId === null && i.privateSale === true;
    const key = `${i.customerId ?? ''}|${privateSale ? 'private' : ''}`;
    const group = groups.get(key) ?? { customerId: i.customerId, privateSale, list: [] };
    group.list.push(i);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ customerId, privateSale, list }) => {
    const withHolds = list.map((item) => ({ item, hold: item.kind ? openHoldOf(holds, item) : null }));
    return { customerId, privateSale, items: withHolds.map(({ item, hold }) => serializeItem(item, action, hold, backings.get(item.entry.id) ?? null)), issueAll: withHolds.filter(({ item, hold }) => item.kind !== null && item.issuable && !hold).length };
  });
}

/** MUT-2008: each repeat date joins its customer's group (a new group when the customer has none); Issue all never takes it. */
function withRepeats(groups: ReturnType<typeof grouped>, repeats: readonly RepeatDueItem[]) {
  if (repeats.length === 0) return groups;
  const out = groups.map((g) => ({ ...g, items: [...g.items] as Array<ReturnType<typeof serializeItem> | ReturnType<typeof serializeRepeatDue>> }));
  for (const r of repeats) {
    const group = out.find((g) => g.customerId === r.schedule.customerId);
    if (group) group.items.push(serializeRepeatDue(r));
    else out.push({ customerId: r.schedule.customerId, privateSale: false, items: [serializeRepeatDue(r)], issueAll: 0 });
  }
  return out;
}

function withRepeatCounts(counts: ReturnType<typeof countsOf>, repeats: readonly RepeatDueItem[]) {
  const byKind = { ...counts.byKind };
  for (const r of repeats) byKind[r.schedule.docType] = (byKind[r.schedule.docType] ?? 0) + 1;
  return { total: counts.total + repeats.length, byKind };
}

function countsOf(items: readonly ViewItem[]) {
  const byKind: Record<string, number> = {};
  for (const i of items) if (i.kind) byKind[i.kind] = (byKind[i.kind] ?? 0) + 1;
  return { total: items.length, byKind };
}

/** Each item's own idempotency key, so a retried batch never issues an item twice (MUT-85: a share is its own item). */
function itemKey(batchKey: string, entryId: string, shareOf?: string): string {
  return `due:${createHash('sha256').update(`${batchKey}\u0000${entryId}${shareOf ? `\u0000${shareOf}` : ''}`).digest('hex').slice(0, 64)}`;
}

function languageOf(value: string): DocumentLanguage {
  return (DOCUMENT_LANGUAGES as readonly string[]).includes(value) ? (value as DocumentLanguage) : 'he';
}

export function registerDocumentsDueRoutes(app: OpenAPIHono<AppEnv>, deps: DocumentsDueDeps): void {
  const { store, issuingProfile, issueOne, audit } = deps;

  /** The single issue for one due item: one line for its amount, VAT included (an Owed typed Plus VAT: its net, MUT-2028), linked to its entry (MUT-648's shape). */
  async function requestFor(organization: Organization, item: DueItem, today: string): Promise<IssueRequest> {
    const issuer = await store.issuing.getIssuer(organization.id);
    const language = languageOf(issuer?.defaultLanguage ?? 'he');
    const owed = item.entry.kind === 'receivable' ? await store.receivables.getById(organization.id, item.entry.id) : null;
    // MUT-85: a lump sum's per-entry document is described by the entry it pays.
    const share = item.shareOf ? await store.receivables.getById(organization.id, item.shareOf) : null;
    const description = (owed ?? share)?.title?.trim() || DEFAULT_LINE_DESCRIPTION[language];
    // MUT-2028: an Owed typed Plus VAT is issued from its net with VAT on top; money (a payment's document) and every other Owed VAT included.
    const line = owed ? owedIssueLine(owed, item.amountMinor) : { unitPriceMinor: item.amountMinor, pricesIncludeVat: true };
    return {
      docType: item.kind as IssueRequest['docType'],
      documentDate: today,
      // MUT-1957: the item's own currency (a USD payment is issued in USD, ADR-544), never the base's.
      currency: item.currency as Currency,
      language,
      // MUT-1956 (S3b): a private sale was skipped by the person already, so it goes with skipCustomer and no customer.
      ...(item.customerId ? { customerId: item.customerId } : item.privateSale ? { skipCustomer: true } : {}),
      ...(owed && owed.dueDate >= today ? { dueDate: owed.dueDate } : {}),
      ...(item.appliesToDocumentId ? { appliesToDocumentId: item.appliesToDocumentId } : {}),
      fromEntry: { kind: apiKind(item.entry.kind), id: item.entry.id, ...(item.shareOf ? { shareOf: item.shareOf } : {}) },
      pricesIncludeVat: line.pricesIncludeVat,
      lines: [{ description, kind: 'SERVICE', quantity: '1', unitPrice: formatMoney({ minor: line.unitPriceMinor, currency: item.currency as Currency }), pricesIncludeVat: line.pricesIncludeVat }],
    } as IssueRequest;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/documents-due',
      tags: ['Issuing'],
      summary: 'Documents due, grouped by client',
      description:
        'MUT-660: what each income entry is due, derived from the client’s documents preference (else the profile default) and what is issued or attached; never stored. view=not-for-invoice lists the entries marked not for invoice instead (kind null). olderThanMonths keeps items dated before today minus N months. Groups are by customerId (null: no client), in the order the items sort; the client’s name is the caller’s. 404 unless invoicing is on.',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('issuing:read')] as const,
      request: { query: DocumentsDueQuerySchema },
      responses: { 200: json('The documents due', DocumentsDueSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const q = c.req.valid('query');
      const list = q.view === 'not-for-invoice' ? { items: notForInvoiceItems(await store.issuing.dueInputs(organization.id)) as ViewItem[], action: 'ISSUE' as const } : await toIssueListOf(store, organization);
      const items = olderThan(list.items, q.olderThanMonths, todayFor(organization, c.get('now')()));
      // MUT-2004: an item the Tax Authority is holding says so (one read for the page).
      const holds = q.view === 'not-for-invoice' || items.length === 0 ? [] : await store.issuing.openHoldsForEntries(organization.id, [...new Set(items.map((i) => i.entry.id))]);
      // MUT-2077: where each item's money stands (a profile with the business words reads it; others ignore it).
      const backings = q.view === 'not-for-invoice' || items.length === 0 ? new Map<string, DueBacking>() : await dueBackingsOf(store, organization.id, items);
      // MUT-2008 (ADR-657): the repeat schedules' dates, in their customers' groups (REPEAT_DOCUMENTS; never in the not-for-invoice view).
      const repeats = q.view !== 'not-for-invoice' && list.action === 'ISSUE' && (await featureOn(c, store, 'repeat_documents')) ? olderThan(await repeatDueOf(store, organization, c.get('now')()), q.olderThanMonths, todayFor(organization, c.get('now')())) : [];
      return c.json({ view: q.view, groups: withRepeats(grouped(items, list.action, holds, backings), repeats), counts: withRepeatCounts(countsOf(items), repeats) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/documents-due/count',
      tags: ['Issuing'],
      summary: 'How many documents are due (Home’s To issue)',
      description: 'MUT-660: every listed item counts (N2), including those that can’t be issued in MTB3A yet (they can be attached or marked). 404 unless invoicing is on.',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: json('The count', DocumentsDueCountSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const repeats = (await featureOn(c, store, 'repeat_documents')) ? await repeatDueOf(store, organization, c.get('now')()) : [];
      return c.json({ total: (await toIssueListOf(store, organization)).items.length + repeats.length }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/documents-due/issue',
      tags: ['Issuing'],
      summary: 'Issue all: one client’s due documents, each with its type and amount',
      description: `MUT-660: issues each item (at most ${ISSUE_ALL_MAX}, one client per call) in turn, through the same single issue as POST /v1/issued-documents: a tax invoice, receipt or invoice-receipt linked to its entry, dated today, one line for its amount with VAT included. Each item answers issued, held (the Tax Authority held its allocation number: issue it on its own to choose) or refused (NOT_DUE, OTHER_CLIENT, a DueReason, or the issue’s own reason). Irreversible per item. The same Idempotency-Key returns the same answer, and an item is never issued twice. 409 ISSUING_SETUP_INCOMPLETE before the setup is done. MUT-2004 (ADR-560): a held item answers with its \`heldKey\`; an item whose entry has an open hold is not sent to the Tax Authority again (held, with that hold’s key). An item sent with \`heldKey\` of a hold the accountant approved (CONTINUE_APPROVED) is issued dated today without an allocation number, and the hold closes as ISSUED; any other hold, another entry’s or an unknown key is 409 ALLOCATION_HOLD_STATE and nothing in the call is issued.`,
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('issuing:write'), idempotent(store, 'documents_due.issue')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(IssueDueRequestSchema) },
      responses: { 200: json('What happened to each item', IssueDueResultSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'issue');
      const body = c.req.valid('json');
      const batchKey = c.req.valid('header')['idempotency-key'];
      const today = todayFor(organization, c.get('now')());
      const due = (await documentsDueOf(store, organization));
      // MUT-2004 (ADR-560): an item already held is never asked for again; one the accountant approved is re-sent by its key.
      const holds = await store.issuing.openHoldsForEntries(organization.id, [...new Set(body.items.map((r) => r.id))]);
      const resend = new Map<string, AllocationHoldRecord>();
      for (const ref of body.items) {
        if (!ref.heldKey) continue;
        const hold = await store.issuing.allocationHold(organization.id, ref.heldKey);
        // Checked for every item before any is issued: a wrong key issues nothing in the call.
        if (hold?.status !== 'CONTINUE_APPROVED' || !holdIsFor(hold, { kind: ref.kind, id: ref.id, shareOf: ref.shareOf ?? hold.entry?.shareOf ?? null })) {
          throw new ApiError('CONFLICT', 'This hold is not approved for issuing without an allocation number', { reason: 'ALLOCATION_HOLD_STATE', heldKey: ref.heldKey, status: hold?.status ?? null });
        }
        resend.set(ref.heldKey, hold);
      }
      const results = [];
      // MUT-731 (ADR-284, eng review #15): the plan's monthly documents ran out partway; the rest are refused, not tried.
      let limit: PlanLimitDetails | null = null;
      // MUT-85: a lump sum has an item per share; a ref without shareOf takes the first share this call hasn't taken.
      const taken = new Set<DueItem>();
      for (const ref of body.items) {
        const approved = ref.heldKey ? resend.get(ref.heldKey)! : null;
        const shareOf = ref.shareOf ?? approved?.entry?.shareOf ?? undefined;
        const item = due.find((d) => d.entry.id === ref.id && apiKind(d.entry.kind) === ref.kind && (shareOf ? d.shareOf === shareOf : !taken.has(d)));
        if (item) taken.add(item);
        const open = item && !approved ? openHoldOf(holds, item) : null;
        const refused = (reason: string) => ({ entry: ref, status: 'refused' as const, reason, document: null, heldKey: null });
        if (limit) results.push(refused('PLAN_LIMIT'));
        else if (!item) results.push(refused('NOT_DUE'));
        else if (item.customerId !== body.customerId || (body.privateSale !== undefined && (item.privateSale === true) !== body.privateSale)) results.push(refused('OTHER_CLIENT'));
        else if (!item.issuable) results.push(refused(item.reason ?? 'NOT_ISSUABLE'));
        // MUT-2004: held already (any open status): answered with its key, the Tax Authority not asked again.
        else if (open) results.push({ entry: ref, status: 'held' as const, reason: 'ALLOCATION_HELD', document: null, heldKey: open.requestKey });
        else {
          try {
            const request = await requestFor(organization, item, today);
            // The drawer's rule: re-sent dated today, without a number; the issue reports CONTINUE and closes the hold as ISSUED.
            const { document } = await issueOne(c, organization, approved ? ({ ...request, withoutAllocation: { heldKey: approved.requestKey } } as IssueRequest) : request, itemKey(batchKey, ref.id, item.shareOf));
            results.push({ entry: ref, status: 'issued' as const, reason: null, document: serializeIssuedDocument(document), heldKey: null });
          } catch (err) {
            if (!(err instanceof ApiError)) throw err;
            if (err.code === 'PLAN_LIMIT') {
              limit = err.details as PlanLimitDetails;
              results.push(refused('PLAN_LIMIT'));
              continue;
            }
            const reason = String((err.details as { reason?: unknown } | undefined)?.reason ?? err.code);
            if (reason === 'ISSUING_SETUP_INCOMPLETE') throw err;
            results.push({ entry: ref, status: reason === 'ALLOCATION_HELD' ? ('held' as const) : ('refused' as const), reason, document: null, heldKey: heldKeyOf(err) });
          }
        }
      }
      // MUT-1957: each item says where it waits (held and refused: To issue, with the refusal's own code).
      const withNext = results.map((r) => ({ ...r, next: nextStepAfterIssueItem(r.status, r.reason, r.document) }));
      return c.json({ results: withNext, issued: results.filter((r) => r.status === 'issued').length, ...(limit ? { limit } : {}) }, 200);
    },
  );

  /** The key a payment's own document is issued under: derived from the request's key and the payment, so a retry never issues twice. */
  const paymentDocumentKey = (key: string, paymentId: string) => `pay:${createHash('sha256').update(`${key}\u0000${paymentId}`).digest('hex').slice(0, 64)}`;

  /**
   * ADR-280: an Owed an issued tax invoice owns is paid only by issuing (MUT-568: the store lets nothing else allocate to
   * a document's Owed). So the payment IS the receipt: one issue of a receipt applying the tax invoice, with the payment's
   * method and date, posts the Received and pays the Owed in the one transaction. There is no "payment only" form of it
   * (issue false is 422 PAYMENT_NEEDS_DOCUMENT), and a refused issue records nothing (the error is the issue's own).
   */
  async function payTaxInvoice(c: Context<AppEnv>, organization: Organization, owed: ReceivableRecord, body: z.infer<typeof SettleReceivableRequestSchema>, issue: boolean | undefined, key: string) {
    await assertWithholdingOn(store, organization.id, c.get('withholdingTax'), body.withholding);
    const document = owed.originId ? await store.issuing.getById(organization.id, owed.originId) : null;
    const { currency, vat } = await issuerPackOf(store, organization.id);
    // MUT-2419: with no statutory currency, a receipt is in its invoice's own.
    const base = (vat.statutory ? currency.base : owed.currency) as Currency;
    if (!document || document.docType !== 'TAX_INVOICE' || owed.currency !== base) throw new ApiError('NOT_FOUND', 'No such receivable');
    if (issue === false) throw new ApiError('VALIDATION_FAILED', 'A payment on a tax invoice is recorded by its receipt', { field: 'issue', reason: 'PAYMENT_NEEDS_DOCUMENT' });
    const { user } = sessionAuth(c);
    const today = todayFor(organization, c.get('now')());
    const outstanding = outstandingMinor(owed);
    const amountMinor = body.amount ? parseAmount(body.amount, base) : outstanding;
    if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: 'amount' });
    const issuer = await store.issuing.getIssuer(organization.id);
    const language = languageOf(issuer?.defaultLanguage ?? 'he');
    const request = {
      docType: 'RECEIPT',
      documentDate: today,
      currency: base,
      language,
      customerId: owed.customerId,
      appliesToDocumentId: document.id,
      // MUT-1443: a cheque prints on the receipt (and is recorded with the payment it posts).
      payment: { method: body.method ?? 'CASH', receivedOn: body.paidAt ? pastMoneyDate(body.paidAt, today, 'paidAt') : today, ...(body.cheque ? { cheque: { number: body.cheque.number, bankCode: body.cheque.bankCode, branch: body.cheque.branch, account: body.cheque.account, maturityOn: body.cheque.maturityOn } } : {}) },
      pricesIncludeVat: true,
      // MUT-1322 (ADR-705): the receipt carries what the client withheld at source; its payment line is the rest.
      ...(body.withholding ? { withholding: body.withholding } : {}),
      lines: [{ description: owed.title?.trim() || DEFAULT_LINE_DESCRIPTION[language], kind: 'SERVICE', quantity: '1', unitPrice: formatMoney({ minor: amountMinor, currency: base }), pricesIncludeVat: true }],
    } as IssueRequest;
    const { document: receipt } = await issueOne(c, organization, request, paymentDocumentKey(key, owed.id));
    const [paid, payment] = await Promise.all([store.receivables.getById(organization.id, owed.id), receipt.paymentId ? store.payments.getById(organization.id, receipt.paymentId) : null]);
    if (!paid || !payment) throw new ApiError('INTERNAL', 'The receipt’s payment vanished');
    const allocations = (await store.payments.listAllocations(organization.id, payment.id)).map((a) => serializeAllocation(a, paid, base, today));
    await audit(c, 'payment.recorded', 'payment', payment.id, { number: payment.number, receivableId: owed.id, amount: formatMoney({ minor: amountMinor, currency: base }), currency: base });
    const next = await nextStepFor(store, c, { paymentId: payment.id, customerId: owed.customerId, attempt: { status: 'issued', document: receipt } });
    return c.json({ receivable: serializeReceivable(paid, today), payment: serializePayment(payment, allocations, null, { userId: user.id, displayName: user.displayName }), issue: { status: 'issued' as const, reason: null, document: serializeIssuedDocument(receipt) }, next }, 201);
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receivables/{receivableId}/settle-and-issue',
      tags: ['Issuing'],
      summary: 'Record a payment against an Owed and issue its document in the same step',
      description:
        'MUT-661 (ADR-280): the payment is recorded exactly as POST /v1/receivables/{id}/settle records it (the amount defaults to what is outstanding, paidAt to today). Then, unless issue is false, the document that payment is due (MUT-660, derived from the client’s documents preference: a receipt on the Owed’s tax invoice, or an invoice-receipt for the amount paid; a payment request first client’s payment gets the document that refers to its request) is issued through the same single issue as POST /v1/issued-documents, linked to the payment. The payment is the commitment: if issuing is refused (no allocation number, the Tax Authority held it, the setup incomplete) the answer is still 201, issue.status says held or failed and why, and the document stays in To issue. A payment due no document (a No document client, marked not for invoice) answers issue.status not_due. The Idempotency-Key covers both: a retry returns the payment recorded before and the document issued before, never a second of either. 404 unless invoicing is on for the profile; 403 for a profile the person doesn’t own.',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:write'), requireScope('issuing:write'), idempotent(store, 'receivables.settle_and_issue')] as const,
      request: { params: ReceivableParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(SettleAndIssueRequestSchema) },
      responses: { 201: json('Recorded, and issued where it could be', SettleAndIssueResponseSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'issue');
      const { issue, ...settleBody } = c.req.valid('json');
      const key = c.req.valid('header')['idempotency-key'];
      const receivable = await store.receivables.getById(organization.id, c.req.valid('param').receivableId);
      if (!receivable || receivable.deletedAt || (!isWorkableCharge(sessionAuth(c), receivable) && receivable.origin !== 'ISSUED_DOCUMENT')) throw new ApiError('NOT_FOUND', 'No such receivable');
      // MUT-2824: an invoice may have taken the entry since an earlier attempt paid it: that payment is the answer, never a second.
      if (receivable.origin === 'ISSUED_DOCUMENT' && !(await settledBefore(store, c))) return payTaxInvoice(c, organization, receivable, settleBody, issue, key);
      const settled = await settleOwed(store, c, receivable, settleBody);
      const paymentId = settled.payment.id;
      // MUT-1957: every answer carries `next`, decided by the one rule (issuing/next-step.ts); `issue.status` stays for older clients.
      const done = async (status: 'issued' | 'not_requested' | 'not_due' | 'held' | 'failed', reason: string | null, document: IssuedDocumentRecord | null, noAttempt = false) => {
        const attempt: NextAttemptRecord = noAttempt ? { status: 'none' } : status === 'issued' && document ? { status: 'issued', document } : status === 'held' || status === 'failed' ? { status, reason: reason ?? status } : status === 'not_requested' ? { status } : { status: 'none' };
        const next = await nextStepFor(store, c, { paymentId, customerId: receivable.customerId, attempt, ...(settleBody.offerAfterSaving === false ? { offerAfterSaving: false } : {}) });
        return c.json({ receivable: settled.receivable, payment: settled.payment, issue: { status, reason, document: document ? serializeIssuedDocument(document) : null }, next }, 201);
      };
      if (issue === false) return done('not_requested', null, null);
      const documentKey = paymentDocumentKey(key, paymentId);
      // A retry after the document was issued: answer with it (the payment is no longer due one).
      const existing = await store.issuing.moneyDocumentOn(organization.id, paymentId);
      if (existing) {
        const document = await store.issuing.getById(organization.id, existing.id);
        if (document) return done('issued', null, document);
      }
      const item = (await documentsDueOf(store, organization)).find((d) => d.entry.kind === 'payment' && d.entry.id === paymentId);
      if (!item) return done('not_due', 'NOT_DUE', null);
      if (!item.issuable) return done('failed', item.reason ?? 'NOT_ISSUABLE', null, true);
      // MUT-1957 (Basel, rec. 3): payment request first with no open request OFFERS a 320 (Later keeps it in To issue); it
      // never issues by itself. An explicit `issue: true` is the person's yes. Every other preference issues by default.
      const preference = preferenceOf(await store.issuing.dueInputs(organization.id), receivable.customerId);
      if (issue === undefined && preference === 'PAYMENT_REQUEST_FIRST' && !item.appliesToDocumentId) return done('not_requested', null, null, true);
      try {
        const { document } = await issueOne(c, organization, await requestFor(organization, item, todayFor(organization, c.get('now')())), documentKey);
        return done('issued', null, document);
      } catch (err) {
        if (!(err instanceof ApiError)) throw err;
        const reason = String((err.details as { reason?: unknown } | undefined)?.reason ?? err.code);
        return done(reason === 'ALLOCATION_HELD' ? 'held' : 'failed', reason, null);
      }
    },
  );

  /** The key a lump sum's per-entry document is issued under: the request's key, the payment and the entry. */
  const shareDocumentKey = (key: string, paymentId: string, receivableId: string) => `share:${createHash('sha256').update(`${key}\u0000${paymentId}\u0000${receivableId}`).digest('hex').slice(0, 64)}`;

  /**
   * MUT-85 (ADR-372): who may issue here, without refusing the money already recorded: null where invoicing is off for
   * the profile (nothing is due), else the profile or why its documents can't be issued now (they wait in To issue).
   */
  async function issuingFor(c: Context<AppEnv>): Promise<{ organization: Organization } | { refused: string } | null> {
    const auth = c.get('auth');
    try {
      const organization = await issuingProfile(c, 'issue');
      if (auth.kind !== 'apiKey' && !hasScope(auth.scopes, 'issuing:write')) return { refused: 'INSUFFICIENT_SCOPE' };
      return { organization };
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      if (err.code === 'NOT_FOUND') return null;
      return { refused: String((err.details as { reason?: unknown } | undefined)?.reason ?? err.code) };
    }
  }

  /**
   * MUT-85 (ADR-372, Basel's option C): after the money is recorded (a lump sum) or applied (MUT-1015), each entry's
   * document, in the request's order. Money first: a refused or held document is that entry's answer, never a rollback,
   * and it waits in To issue. A retry answers with the document issued before (keys derived from the request's key, the
   * payment and the entry). `whole`: the payment isn't in shares (one entry, or money left unapplied), so its one
   * document is the whole payment's, and every entry answers with it.
   */
  async function issueShares(c: Context<AppEnv>, organization: Organization, paymentId: string, receivableIds: readonly string[], key: string, whole: boolean) {
    const today = todayFor(organization, c.get('now')());
    const due = (await documentsDueOf(store, organization)).filter((d) => d.entry.kind === 'payment' && d.entry.id === paymentId);
    const results: Array<{ receivableId: string; status: 'issued' | 'not_due' | 'held' | 'failed'; reason: string | null; document: ReturnType<typeof serializeIssuedDocument> | null; heldKey: string | null }> = [];
    let limited = false;
    for (const receivableId of receivableIds) {
      const answer = (status: 'issued' | 'not_due' | 'held' | 'failed', reason: string | null, document: IssuedDocumentRecord | null, heldKey: string | null = null) => ({ receivableId, status, reason, document: document ? serializeIssuedDocument(document) : null, heldKey });
      // Issued before (a retry): the share's own document, or the whole payment's.
      const existing = await store.issuing.moneyDocumentOn(organization.id, paymentId, whole ? undefined : receivableId);
      const earlier = existing ? await store.issuing.getById(organization.id, existing.id) : null;
      if (earlier) {
        results.push(answer('issued', null, earlier));
        continue;
      }
      const item = due.find((d) => (whole ? !d.shareOf : d.shareOf === receivableId));
      // The whole payment's one document, issued for the first entry: the others answer with it.
      const first = whole ? results[0] : undefined;
      if (first) results.push({ ...first, receivableId });
      else if (!item) results.push(answer('not_due', 'NOT_DUE', null));
      else if (!item.issuable) results.push(answer('failed', item.reason ?? 'NOT_ISSUABLE', null));
      else if (limited) results.push(answer('failed', 'PLAN_LIMIT', null));
      else {
        try {
          const { document } = await issueOne(c, organization, await requestFor(organization, item, today), shareDocumentKey(key, paymentId, whole ? 'whole' : receivableId));
          results.push(answer('issued', null, document));
        } catch (err) {
          if (!(err instanceof ApiError)) throw err;
          const reason = err.code === 'PLAN_LIMIT' ? 'PLAN_LIMIT' : String((err.details as { reason?: unknown } | undefined)?.reason ?? err.code);
          // MUT-731: the plan's documents ran out; the rest aren't tried.
          if (reason === 'PLAN_LIMIT') limited = true;
          results.push(answer(reason === 'ALLOCATION_HELD' ? 'held' : 'failed', reason, null, heldKeyOf(err)));
        }
      }
    }
    return results;
  }

  /**
   * MUT-1957: `next` for a batch or an applied payment: one per entry (its share's attempt) and one for the payment. A
   * profile with invoicing off has no `issues`, and answers NONE for the payment.
   */
  async function nextOfIssues(c: Context<AppEnv>, paymentId: string, customerId: string | null, issues: readonly BatchIssue[], offerAfterSaving: boolean | undefined) {
    const offer = offerAfterSaving === false ? { offerAfterSaving: false } : {};
    const entries = await Promise.all(issues.map(async (i) => ({ ...i, next: await nextStepFor(store, c, { paymentId, customerId, receivableId: i.receivableId, attempt: attemptOfIssue(i), ...offer }) })));
    const payment = await nextStepFor(store, c, { paymentId, customerId, attempt: paymentAttempt(issues), ...offer });
    return { issues: entries, payment };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receivables/settle',
      tags: ['Receivables'],
      summary: 'Record one payment that pays several Owed entries of a client, and issue each entry’s document in the same step',
      description:
        'MUT-85 (ADR-372): one transfer, one payment, one allocation per entry, written in one transaction (all or nothing). The request names every allocation; the payment’s amount is their sum. Each entry is an Owed a person recorded (origin ADJUSTMENT) of `customerId`; any other (a tax invoice’s Owed is paid by its receipt, ADR-280.4), another client’s or a missing one answers 404 and nothing is written. 422 with the allocation reasons (CURRENCY_MISMATCH, RECEIVABLE_NOT_OPEN, ALLOCATION_EXCEEDS_OUTSTANDING with receivableId and outstanding, ALLOCATION_DUPLICATE), and for paidAt as the single settle. 409 VERSION_MISMATCH when another settle changed an entry meanwhile. An entry dated after today may be paid (MUT-392 D2). Then, unless issue is false, and only where invoicing is on for the profile, each entry gets its own document (Basel’s option C): the one that entry’s share is due (MUT-660), linked to the payment and that entry. Money first: a refused or held document is that entry’s answer in `issues` and waits in To issue; the payment stands. The Idempotency-Key covers both: a retry returns the payment and documents recorded before (MUT-709), never a second of either.',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:write'), idempotent(store, 'receivables.settle_batch')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(SettleBatchRequestSchema) },
      responses: { 201: json('Recorded, and issued where it could be', SettleBatchResponseSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const { issue, offerAfterSaving, ...money } = c.req.valid('json');
      const key = c.req.valid('header')['idempotency-key'];
      const today = todayFor(organization, c.get('now')());
      const settled = await settleOwedBatch(store, c, money);
      const ids = settled.receivables.map((r) => r.id);
      const issuing = await issuingFor(c);
      const issues: BatchIssue[] = !issuing
        ? []
        : issue === false
          ? ids.map((receivableId) => ({ receivableId, status: 'not_requested' as const, reason: null, document: null }))
          : 'refused' in issuing
            ? ids.map((receivableId) => ({ receivableId, status: 'failed' as const, reason: issuing.refused, document: null }))
            : await issueShares(c, issuing.organization, settled.payment.id, ids, key, ids.length === 1);
      const next = await nextOfIssues(c, settled.payment.id, money.customerId, issues, offerAfterSaving);
      return c.json({ payment: settled.payment, receivables: settled.receivables.map((r) => serializeReceivable(r, today)), issues: next.issues, next: next.payment }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/payments/{paymentId}/apply',
      tags: ['Payments'],
      summary: 'Apply money you logged as Received to your client’s Owed entries, and issue each entry’s document',
      description:
        'MUT-1015 (ADR-373): an allocation of that same payment, never a second payment, in one transaction (all or nothing). Only a POSTED Received this person captured, on a profile they own and not a Malafat firm (any other payment is 404). The payment needs a client (422 CUSTOMER_REQUIRED; link it first with PUT /v1/payments/{id}/client). Each entry is an Owed a person recorded (origin ADJUSTMENT) of that client, in the payment’s currency (404 otherwise, as POST /v1/receivables/settle). The sum may be less than what is unallocated (the rest stays unallocated); more than that, or more than an entry owes, is 422 with the allocation reasons. paidAt of each entry is the payment’s receivedOn. Money that already has its own document may be applied and nothing new is issued for it (issues: not_due, HAS_DOCUMENT), except to an entry with an issued payment request: 409 HAS_DOCUMENT. Otherwise, unless issue is false and only where invoicing is on, each entry gets its document in the same step as the lump sum does (ADR-372); when money stays unapplied the payment keeps one document for the whole. A race with another settle or apply is 409 VERSION_MISMATCH. A retry with the same Idempotency-Key, after a 5xx too, answers with what the first attempt applied.',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:write'), idempotent(store, 'payments.apply')] as const,
      request: { params: PaymentParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(ApplyPaymentRequestSchema) },
      responses: { 200: json('Applied, and issued where it could be', ApplyPaymentResponseSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const { issue, offerAfterSaving, ...money } = c.req.valid('json');
      const key = c.req.valid('header')['idempotency-key'];
      const today = todayFor(organization, c.get('now')());
      const paymentId = c.req.valid('param').paymentId;
      const applied = await applyReceived(store, c, paymentId, money);
      const ids = applied.receivables.map((r) => r.id);
      const issuing = await issuingFor(c);
      const issues: BatchIssue[] = !issuing
        ? []
        : issue === false
          ? ids.map((receivableId) => ({ receivableId, status: 'not_requested' as const, reason: null, document: null }))
          : applied.documented
            ? ids.map((receivableId) => ({ receivableId, status: 'not_due' as const, reason: 'HAS_DOCUMENT', document: null }))
            : 'refused' in issuing
              ? ids.map((receivableId) => ({ receivableId, status: 'failed' as const, reason: issuing.refused, document: null }))
              : await issueShares(c, issuing.organization, paymentId, ids, key, !applied.inShares);
      const next = await nextOfIssues(c, paymentId, applied.payment.customerId, issues, offerAfterSaving);
      return c.json({ payment: applied.payment, receivables: applied.receivables.map((r) => serializeReceivable(r, today)), issues: next.issues, next: next.payment }, 200);
    },
  );

  async function mark(c: Context<AppEnv>, organization: Organization, items: NotForInvoiceItem[], value: boolean) {
    // MUT-2767: the country's rules may not allow the mark; bringing an entry back always works.
    if (value && !(await issuerPackOf(store, organization.id)).issuing.notForInvoiceAllowed) {
      throw new ApiError('CONFLICT', 'The rules of this business’s country do not allow leaving income without a document', { reason: 'NOT_FOR_INVOICE_NOT_ALLOWED' });
    }
    const result = await store.issuing.setNotForInvoice(organization.id, items, value, c.get('now')());
    switch (result.kind) {
      case 'not_found':
        throw new ApiError('NOT_FOUND', 'No such entry', { kind: apiKind(result.item.kind), id: result.item.id });
      case 'stale':
        throw new ApiError('CONFLICT', 'The entry changed since you read it', { reason: 'VERSION_MISMATCH', currentVersion: result.version });
      case 'has_tax_document':
        throw new ApiError('CONFLICT', 'This entry has a tax document; issue a credit note first', { reason: 'HAS_TAX_DOCUMENT', kind: apiKind(result.item.kind), id: result.item.id });
      case 'done':
        return result;
    }
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/documents-due/not-for-invoice',
      tags: ['Issuing'],
      summary: 'Mark entries not for invoice, or bring them back (bulk)',
      description:
        'MUT-660: all or nothing, in one transaction. A marked entry is due no document and counts outside Invoice income (it stays in All income, the accountant’s view and exports). An entry already at `value` is left alone, so a replay changes nothing (`changed` counts what changed). Marking an entry with a tax document (a live tax invoice or an invoice-receipt; a receipt doesn’t count) is 409 HAS_TAX_DOCUMENT and changes nothing: a credit note comes first. MUT-2767: where the country’s rules don’t allow the mark, `value: true` is 409 NOT_FOR_INVOICE_NOT_ALLOWED; `false` always works.',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('issuing:write'), idempotent(store, 'documents_due.not_for_invoice')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(NotForInvoiceRequestSchema) },
      responses: { 200: json('Done', NotForInvoiceResultSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'issue');
      const body = c.req.valid('json');
      const result = await mark(c, organization, body.items.map((i: { kind: EntryKind; id: string }) => ({ kind: storeKind(i.kind), id: i.id })), body.value);
      if (result.changed > 0) await audit(c, body.value ? 'documents_due.marked_not_for_invoice' : 'documents_due.unmarked_not_for_invoice', 'organization', organization.id, { count: result.changed });
      return c.json({ changed: result.changed }, 200);
    },
  );

  for (const kind of ['owed', 'received'] as const) {
    const path = kind === 'owed' ? '/v1/receivables/{receivableId}/not-for-invoice' : '/v1/payments/{paymentId}/not-for-invoice';
    app.openapi(
      createRoute({
        method: 'put',
        path,
        tags: ['Issuing'],
        summary: kind === 'owed' ? 'Mark an Owed entry not for invoice, or bring it back' : 'Mark a Received entry not for invoice, or bring it back',
        description: 'MUT-660: the single-entry form of POST /v1/documents-due/not-for-invoice, with the version you read in If-Match (409 VERSION_MISMATCH otherwise). Setting the value it already has answers 200 unchanged. 409 HAS_TAX_DOCUMENT as there.',
        security: [{ session: [] }, { deviceSession: [] }],
        middleware: [requireScope('issuing:write'), ifMatch()] as const,
        request: { params: kind === 'owed' ? ReceivableParamSchema : PaymentParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(SetNotForInvoiceRequestSchema) },
        responses: { 200: json('Set', NotForInvoiceEntrySchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
      }),
      async (c) => {
        const organization = await issuingProfile(c, 'issue');
        const params = c.req.valid('param') as { receivableId?: string; paymentId?: string };
        const id = (params.receivableId ?? params.paymentId)!;
        const result = await mark(c, organization, [{ kind: storeKind(kind), id, expectedVersion: c.get('expectedVersion') }], c.req.valid('json').value);
        const record = kind === 'owed' ? result.receivables[0] : result.payments[0];
        if (!record) throw new ApiError('NOT_FOUND', 'No such entry');
        if (result.changed > 0) await audit(c, record.notForInvoice ? 'documents_due.marked_not_for_invoice' : 'documents_due.unmarked_not_for_invoice', kind === 'owed' ? 'receivable' : 'payment', id, { count: 1 });
        return c.json({ kind, id, notForInvoice: record.notForInvoice, version: record.version }, 200);
      },
    );
  }
}
