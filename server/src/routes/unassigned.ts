import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AttachmentStorage } from '../attachments/storage.js';
import { requireScope, sessionAuth, type AppEnv, type InvoiceInboxDoor } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { moveLibraryReceipt, receiptAudit, writableTarget, type ReceiptActor, type ReceiptDeps } from '../expenses/receipts-compose.js';
import { idempotent } from '../idempotency.js';
import { INCOME_INVOICE_DISCARDED } from '../income-invoices/audit.js';
import { invoiceInboxKindAllowed } from '../income-invoices/gate.js';
import { isBusinessProfile, ownsProfile } from '../personal-profile.js';
import { removeThumbnail } from '../receipts/thumbnails/keys.js';
import type { LedgerStore } from '../repositories/ports.js';
import { invoiceCopyToProfile } from '../review/reroute.js';
import { CurrencySchema } from '../schemas.js';
import { ASSIGN_REFUSALS, assignOne, refusalCode, refused, type AssignOutcome } from '../unassigned/assign.js';
import { MATCH_REASONS, NO_MATCH_REASONS } from '../unassigned/match.js';
import { countUnassigned, listUnassigned, UNASSIGNED_LIMIT, UNASSIGNED_SOURCES, type UnassignedRecord, type UnassignedScope } from '../unassigned/rows.js';
import { DISCARDED_FILE_RETENTION_MS } from './income-invoices.js';
import { invoiceInboxOpenFor } from './review.js';
import { PERSON } from './security.js';
import { errorResponses, IdempotencyHeaderSchema, validationResponse } from './shared.js';

/**
 * MUT-2547 (epic MUT-2445, ADR-762): Unassigned, the files a person looked at in Waiting for you and didn't know, and the
 * files that sit on nothing. For the people of a Business profile who can write its books; never a submitter, never an
 * accountant. A file here is still To review: no list, total, report, export or period counts it until it is assigned.
 *
 *   GET  /v1/unassigned           the files, newest first, each with a suggestion and why, or why there is none
 *   GET  /v1/unassigned/count     the number beside the place
 *   POST /v1/unassigned/mark      "I don't know this one", or back to Waiting for you
 *   POST /v1/unassigned/assign    each file to a customer or supplier, known or new
 *   POST /v1/unassigned/move      to another business of yours, by the existing move rules
 *   POST /v1/unassigned/delete
 *
 * Every write takes many and answers per file: one that fails never stops the others.
 */
export const UNASSIGNED_ENDPOINTS: ReadonlySet<string> = new Set(['GET /v1/unassigned', 'GET /v1/unassigned/count', 'POST /v1/unassigned/mark', 'POST /v1/unassigned/assign', 'POST /v1/unassigned/move', 'POST /v1/unassigned/delete']);

const SINCE = 'Since 1.593.0-mut2547.';
export const MAX_UNASSIGNED_ITEMS = 50;
const itemRef = z.object({ id: z.string().regex(/^(receipt|invoice|file):[0-9a-f-]{36}$/), version: z.number().int().positive() }).strict();
const items = z.array(itemRef).min(1).max(MAX_UNASSIGNED_ITEMS);
const partyName = z.string().trim().min(1).max(200);
const taxNumber = z.string().trim().max(32).nullable().optional();
const uuid = z.string().uuid();

const MatchSchema = z.object({ kind: z.enum(['CUSTOMER', 'SUPPLIER']), id: uuid, name: z.string(), reason: z.enum(MATCH_REASONS).nullable().openapi({ description: 'Null: only a similar name.' }) }).openapi('UnassignedMatch');

export const UnassignedItemSchema = z
  .object({
    id: z.string().openapi({ description: '`receipt:<id>`, `invoice:<id>` (as in To review) or `file:<id>` (a file on nothing).' }),
    version: z.number().int().positive(),
    filename: z.string(),
    mimeType: z.string(),
    source: z.enum(UNASSIGNED_SOURCES),
    arrivedAt: z.string().datetime(),
    opens: z.object({ kind: z.enum(['RECEIPT', 'INVOICE_COPY', 'FILE']), id: uuid }),
    readState: z.enum(['READING', 'READ', 'FAILED']),
    read: z.object({
      party: z.string().nullable(),
      taxNumber: z.string().nullable(),
      phone: z.string().nullable(),
      number: z.string().nullable(),
      amountMinor: z.string().nullable().openapi({ description: 'Minor units of `currency` (ADR-004). Never add two currencies.' }),
      currency: CurrencySchema.nullable(),
      date: z.string().nullable(),
    }),
    suggestion: z
      .object({
        kind: z.enum(['CUSTOMER', 'SUPPLIER', 'BUSINESS']),
        id: uuid,
        name: z.string(),
        reason: z.enum(MATCH_REASONS),
        count: z.number().int().positive().nullable().openapi({ description: 'ASSIGNED_BEFORE: how many earlier files.' }),
        categoryId: uuid.nullable().openapi({ description: 'SUPPLIER: the category it usually gets.' }),
      })
      .nullable()
      .openapi({ description: 'A suggestion only: nothing is applied until someone assigns the file.' }),
    none: z.enum(NO_MATCH_REASONS).nullable().openapi({ description: 'Why there is no suggestion. TIE: several fit equally.' }),
    matches: z.array(MatchSchema).openapi({ description: 'The picker’s first rows, best first.' }),
    can: z.object({ customer: z.boolean(), supplier: z.boolean(), addNew: z.boolean(), move: z.boolean() }).openapi({ description: 'What this caller can do with this file.' }),
  })
  .openapi('UnassignedItem');

export const UnassignedListSchema = z
  .object({
    total: z.number().int().nonnegative().openapi({ description: 'Every file here; `items` holds the newest.' }),
    items: z.array(UnassignedItemSchema).max(UNASSIGNED_LIMIT),
    profiles: z.array(z.object({ id: uuid, name: z.string(), takesInvoices: z.boolean() })).openapi({ description: 'Your other profiles a file can move to; an invoice copy only where `takesInvoices`.' }),
  })
  .openapi('UnassignedList');

const ResultSchema = z
  .object({
    id: z.string(),
    status: z.enum(['done', 'filed', 'waiting', 'refused']).openapi({ description: 'filed: in the books now. waiting: its customer or supplier is set and it is back in Waiting for you for what is `missing`. refused: nothing changed, it is still here.' }),
    reason: z.enum(ASSIGN_REFUSALS).nullable(),
    code: z.string().nullable().openapi({ description: 'The rule that refused it, e.g. PERIOD_CLOSED.' }),
    missing: z.array(z.string()),
    entry: z.object({ kind: z.enum(['EXPENSE', 'OWED', 'RECEIVED', 'FILE']), id: uuid }).nullable(),
    version: z.number().int().positive().nullable().openapi({ description: 'mark: the version the file has now.' }),
  })
  .openapi('UnassignedResult');
export const UnassignedResultsSchema = z.object({ results: z.array(ResultSchema), done: z.number().int().nonnegative() }).openapi('UnassignedResults');
type Result = z.infer<typeof ResultSchema>;

export const AssignToSchema = z
  .union([
    z.object({ kind: z.literal('CUSTOMER'), id: uuid }).strict(),
    z.object({ kind: z.literal('SUPPLIER'), id: uuid }).strict(),
    z.object({ kind: z.literal('CUSTOMER'), name: partyName, taxNumber }).strict(),
    z.object({ kind: z.literal('SUPPLIER'), name: partyName, taxNumber, phone: z.string().trim().max(32).nullable().optional() }).strict(),
  ])
  .openapi('UnassignedAssignTo');

export interface UnassignedRouteOptions {
  store: LedgerStore;
  /** Beneath the guard: a re-route's copies and the target profile's rows. Every permission is checked on `store` first. */
  rawStore: LedgerStore;
  storage: AttachmentStorage;
  urlTtlSeconds: number;
  scanning: boolean;
  receiptsLibrary: boolean;
  invoiceInbox: InvoiceInboxDoor;
}

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const TAG = ['Unassigned'];

export function unassignedRoutes(options: UnassignedRouteOptions): OpenAPIHono<AppEnv> {
  const { store, rawStore, storage } = options;
  const app = new OpenAPIHono<AppEnv>();
  const receiptDeps: ReceiptDeps = { store, storage, urlTtlSeconds: options.urlTtlSeconds, reading: null };
  const answers = { 200: { description: 'Per file', content: { 'application/json': { schema: UnassignedResultsSchema } } }, ...validationResponse, ...errorResponses };

  async function scopeOf(c: Context<AppEnv>): Promise<UnassignedScope> {
    const { organization, user, membershipRole, firmRole, scopes, access } = sessionAuth(c);
    if (access === 'accountant' || !membershipRole || firmRole === 'SUBMITTER' || membershipRole === 'SUBMITTER') throw new ApiError('ROLE_NOT_PERMITTED', 'Unassigned is for the people who keep this profile’s books', { action: 'unassigned', role: firmRole ?? membershipRole ?? 'ACCOUNTANT' });
    if (!isBusinessProfile(organization)) throw new ApiError('PROFILE_KIND_NOT_ALLOWED', 'Unassigned is for Business profiles', { profileKind: 'personal' });
    const owns = ownsProfile(organization, user.id, membershipRole);
    return {
      store,
      organization,
      user,
      now: c.get('now')(),
      access: {
        receipts: options.receiptsLibrary && scopes.includes('expenses:read'),
        invoices: owns && scopes.includes('payments:read') && invoiceInboxKindAllowed(organization) && (await invoiceInboxOpenFor(store, user.id, options.invoiceInbox)),
        files: owns && scopes.includes('issuing:write'),
      },
    };
  }

  function receiptActor(c: Context<AppEnv>): ReceiptActor {
    const { organization, user } = sessionAuth(c);
    return { organization, userId: user.id, requestId: c.get('requestId'), now: c.get('now')(), audit: receiptAudit(store, { organizationId: organization.id, userId: user.id, requestId: c.get('requestId') }) };
  }

  async function audit(c: Context<AppEnv>, action: string, entityType: string, entityId: string, metadata: Record<string, string | boolean | null>) {
    const { organization, user } = sessionAuth(c);
    await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action, entityType, entityId, metadata, requestId: c.get('requestId') });
  }

  /** The file, at the version the person saw. `anywhere`: also one still in Waiting for you (marking is how it gets here). */
  async function find(scope: UnassignedScope, ref: z.infer<typeof itemRef>, anywhere = false): Promise<UnassignedRecord | AssignOutcome> {
    const [prefix, id] = ref.id.split(':') as [string, string];
    const orgId = scope.organization.id;
    if (prefix === 'receipt') {
      const record = scope.access.receipts ? await store.expenseReceipts.getById(orgId, id) : null;
      if (!record || record.status !== 'READY') return refused('NOT_FOUND');
      return record.filingStatus === 'TO_REVIEW' && record.version === ref.version && (anywhere || record.unknownAt) ? { kind: 'receipt', record } : refused('CHANGED');
    }
    if (prefix === 'invoice') {
      const record = scope.access.invoices ? await store.incomeInvoices.getById(orgId, id) : null;
      if (!record || record.status === 'PENDING_UPLOAD') return refused('NOT_FOUND');
      return record.status === 'TO_REVIEW' && record.version === ref.version && (anywhere || record.unknownAt) ? { kind: 'invoice', record } : refused('CHANGED');
    }
    const record = scope.access.files && !anywhere ? await store.attachments.getById(orgId, id) : null;
    if (!record) return refused('NOT_FOUND');
    return record.status === 'READY' && !record.customerId && !record.projectId && !record.paymentId && !record.issuedDocumentId ? { kind: 'file', record } : refused('CHANGED');
  }

  /** Each file on its own: a rule that says no is that file's answer, and the rest go on. */
  async function each(c: Context<AppEnv>, refs: ReadonlyArray<z.infer<typeof itemRef>>, anywhere: boolean, work: (scope: UnassignedScope, u: UnassignedRecord) => Promise<Partial<Result>>) {
    const scope = await scopeOf(c);
    const results: Result[] = [];
    for (const ref of refs) {
      const blank: Result = { id: ref.id, status: 'done', reason: null, code: null, missing: [], entry: null, version: null };
      const found = await find(scope, ref, anywhere);
      if ('status' in found) {
        results.push({ ...blank, ...found });
        continue;
      }
      try {
        results.push({ ...blank, ...(await work(scope, found)) });
      } catch (err) {
        const code = refusalCode(err);
        if (!code) throw err;
        results.push({ ...blank, ...refused('REFUSED', code) });
      }
    }
    return { results, done: results.filter((r) => r.status !== 'refused').length };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/unassigned',
      tags: TAG,
      summary: 'The files nobody recognised, each with a suggestion or why there is none (MUT-2547)',
      description: `The files a person said they don't know, and the files on no customer, payment or document; newest first, at most ${UNASSIGNED_LIMIT}. A suggestion is an exact tax number, else an exact phone, else what was assigned before, else an exact name, else the one other business this supplier is filed in; when two fit equally there is none (\`none\` TIE). Nothing here counts anywhere until it is assigned. 403 for an accountant or a submitter, and on a Personal profile. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: { description: 'The files', content: { 'application/json': { schema: UnassignedListSchema } } }, ...errorResponses },
    }),
    async (c) => {
      c.header('Cache-Control', 'private, no-store');
      return c.json((await listUnassigned(await scopeOf(c))) as z.infer<typeof UnassignedListSchema>, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/unassigned/count',
      tags: TAG,
      summary: 'How many files are unassigned (MUT-2547)',
      description: `The number beside the place. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: { description: 'The count', content: { 'application/json': { schema: z.object({ total: z.number().int().nonnegative() }).openapi('UnassignedCount') } } }, ...errorResponses },
    }),
    async (c) => {
      c.header('Cache-Control', 'private, no-store');
      return c.json({ total: await countUnassigned(await scopeOf(c)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/unassigned/mark',
      tags: TAG,
      summary: '"I don’t know this one": from Waiting for you to Unassigned, or back (MUT-2547)',
      description: `\`unknown\` true moves each To-review receipt or invoice copy here; false puts it back in Waiting for you. It stays To review either way. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, 'unassigned.mark')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(z.object({ items, unknown: z.boolean() }).strict().openapi('UnassignedMarkRequest')) },
      responses: answers,
    }),
    async (c) => {
      const body = c.req.valid('json');
      const answer = await each(c, body.items, true, async (scope, u) => {
        const at = body.unknown ? scope.now : null;
        if (u.kind === 'file') return refused('NOT_ALLOWED');
        const orgId = scope.organization.id;
        const result = u.kind === 'receipt' ? await store.expenseReceipts.setUnknown(orgId, u.record.id, u.record.version, at) : await store.incomeInvoices.setUnknown(orgId, u.record.id, u.record.version, at);
        if (result.kind !== 'updated') return refused('CHANGED');
        await audit(c, body.unknown ? 'unassigned.marked' : 'unassigned.returned', 'review_item', `${u.kind}:${u.record.id}`, {});
        return { version: result.record.version };
      });
      return c.json(answer, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/unassigned/assign',
      tags: TAG,
      summary: 'Assign files to a customer or a supplier, one you have or a new one (MUT-2547)',
      description: `At most ${MAX_UNASSIGNED_ITEMS}, each with its own \`to\`. A supplier's file is recorded as an expense, a customer's as income, by the approvals To review uses (closed periods, roles, plan limits); when something it needs was not read it goes back to Waiting for you with its party filled in (\`waiting\`, \`missing\`). A file on nothing becomes the customer's document. What the file said is remembered for the next one. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, 'unassigned.assign')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(z.object({ items: z.array(itemRef.extend({ to: AssignToSchema }).strict()).min(1).max(MAX_UNASSIGNED_ITEMS) }).strict().openapi('UnassignedAssignRequest')) },
      responses: answers,
    }),
    async (c) => {
      const body = c.req.valid('json');
      const to = new Map(body.items.map((i) => [i.id, i.to]));
      const batchKey = c.req.valid('header')['idempotency-key'];
      const added = new Map<string, string>();
      const answer = await each(c, body.items, false, async (scope, u) => {
        const id = `${u.kind}:${u.record.id}`;
        const target = to.get(id)!;
        const outcome = await assignOne({ scope, rawStore, storage, scanning: options.scanning, actor: receiptActor(c), batchKey, added, notices: c.get('approvalNotices') }, u, target);
        if (outcome.status !== 'refused') await audit(c, 'unassigned.assigned', 'review_item', id, { to: target.kind, new: !('id' in target), outcome: outcome.status });
        return outcome;
      });
      return c.json(answer, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/unassigned/move',
      tags: TAG,
      summary: 'Move files to another business of yours (MUT-2547)',
      description: `By the move rules of a To-review receipt (MUT-503) and an invoice copy (MUT-1490). It waits in that business’s Waiting for you. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, 'unassigned.move')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(z.object({ items, profileId: uuid }).strict().openapi('UnassignedMoveRequest')) },
      responses: answers,
    }),
    async (c) => {
      const body = c.req.valid('json');
      const billingGate = c.get('billingGate') === true;
      const answer = await each(c, body.items, false, async (scope, u) => {
        if (u.kind === 'file') return refused('NOT_ALLOWED');
        if (body.profileId === scope.organization.id) return refused('REFUSED', 'SAME_PROFILE');
        if (u.kind === 'receipt') await moveLibraryReceipt(receiptDeps, receiptActor(c), u.record.id, body.profileId, { billingGate, reportError: c.get('reportError') });
        else {
          const target = await writableTarget(receiptDeps, receiptActor(c), body.profileId, billingGate);
          const membership = await store.memberships.find(scope.user.id, target.id);
          if (!invoiceInboxKindAllowed(target) || !ownsProfile(target, scope.user.id, membership?.role ?? null)) return refused('REFUSED', 'PROFILE_KIND_NOT_ALLOWED');
          await invoiceCopyToProfile({ store: rawStore, storage, scanning: options.scanning }, { organization: scope.organization, userId: scope.user.id, now: scope.now }, u.record, target);
        }
        await audit(c, 'unassigned.moved', 'review_item', `${u.kind}:${u.record.id}`, { toProfileId: body.profileId });
        return {};
      });
      return c.json(answer, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/unassigned/delete',
      tags: TAG,
      summary: 'Delete files from Unassigned (MUT-2547)',
      description: `As each is deleted where it came from: a receipt with its file, an invoice copy discarded (its file goes after 30 days), a file on nothing removed. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('expenses:write'), idempotent(store, 'unassigned.delete')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(z.object({ items }).strict().openapi('UnassignedDeleteRequest')) },
      responses: answers,
    }),
    async (c) => {
      const answer = await each(c, c.req.valid('json').items, false, async (scope, u) => {
        const orgId = scope.organization.id;
        if (u.kind === 'invoice') {
          const gone = await store.incomeInvoices.discard(orgId, u.record.id, scope.now, new Date(scope.now.getTime() + DISCARDED_FILE_RETENTION_MS));
          if (gone.kind !== 'updated') return refused('CHANGED');
          await audit(c, INCOME_INVOICE_DISCARDED, 'income_invoice', u.record.id, {});
          return {};
        }
        const gone = u.kind === 'receipt' ? await store.expenseReceipts.softDelete(orgId, u.record.id, scope.now) : await store.attachments.removeUnplaced(orgId, u.record.id, scope.now);
        if (!gone) return refused('CHANGED');
        await storage.remove(u.record.storageKey);
        if (u.kind === 'receipt') await removeThumbnail(storage, u.record);
        await audit(c, u.kind === 'receipt' ? 'expense_receipt.deleted' : 'attachment.deleted', u.kind === 'receipt' ? 'expense_receipt' : 'attachment', u.record.id, {});
        return {};
      });
      return c.json(answer, 200);
    },
  );

  return app;
}
