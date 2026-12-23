import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { ApiError } from '../errors.js';
import { idempotent, identityIdempotent } from '../idempotency.js';
import { postManualEntry, reverseManualEntry } from '../general-ledger/manual.js';
import { accountantDoor, bookkeeperDoor, type LedgerActor } from '../general-ledger/access.js';
import { MAPPING_KINDS, type GlAccount, type GlBooks, type MappingKind } from '../general-ledger/records.js';
import {
  LedgerAccountCreateSchema, LedgerAccountListSchema, LedgerAccountParamSchema, LedgerAccountPatchSchema, LedgerAccountSchema, LedgerBooksSchema, LedgerBooksStateSchema,
  LedgerBooksPreviewSchema, LedgerYearParamSchema, LedgerYearReopenSchema, LedgerYearsSchema, LedgerEntriesQuerySchema, LedgerEntryListSchema, LedgerEntryParamSchema, LedgerEntrySchema, LedgerManualEntrySchema, LedgerReversalSchema, LedgerMappingListSchema, LedgerMappingParamSchema, LedgerMappingPutSchema, LedgerMappingSchema,
} from '../general-ledger/schemas.js';
import type { BackgroundJob } from '../background/records.js';
import { previewReplay, startReplay } from '../general-ledger/replay/job.js';
import type { ReplayProgress } from '../general-ledger/replay/records.js';
import { closeYear, nextYear, reopenYear } from '../general-ledger/year-close.js';
import { booksNotOpen } from '../general-ledger/chart.js';
import { releaseHeldEvents } from '../general-ledger/partner-events/post.js';
import { LedgerHeldEventListSchema } from '../general-ledger/partner-events/schemas.js';
import { addAccount, archiveAccount, deleteAccount, openBooks, putMapping, readChart, updateAccount } from '../general-ledger/service.js';
import type { GlEntryView } from '../general-ledger/journal.js';
import { formatMoney, type Currency } from '../money.js';
import { decodeEntryCursor, encodeEntryCursor, parseLimit } from '../pagination.js';
import { ifMatch } from '../if-match.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, IfMatchHeaderSchema, ProfileIdParamSchema } from '../schemas.js';
import { LEDGER_REPORT_PATHS, mountLedgerReports } from './general-ledger-reports.js';
import { expectedVersionOf } from './tax-identity.js';

/**
 * MUT-1280 (epic MUT-1277, ADR-564; `.claude/designs/general-ledger.md` §6): the books' chart, mappings and journal, one set of
 * handlers mounted twice (general-ledger/access.ts says who passes each):
 *
 *     /v1/clients/{profileId}/ledger/…   the accountant (no X-Mutaba3a-Profile)
 *     /v1/ledger/…                       the firm's Bookkeeper, on the selected profile
 *
 * GENERAL_LEDGER off: every route answers 404 before authentication (app.ts). Sessions only, and the door is the whole gate
 * (no scope: no owner's session holds `ledger`); authenticate() answers API keys and delegated tokens 403
 * LEDGER_ACCOUNTANT_ONLY (general-ledger/access.ts).
 */
const CLIENT_BASE = '/v1/clients/{profileId}/ledger';
const PROFILE_BASE = '/v1/ledger';
const PATHS = [
  ['get', '/books'], ['get', '/books/preview'], ['post', '/books'], ['get', '/accounts'], ['post', '/accounts'], ['patch', '/accounts/{accountId}'],
  ['delete', '/accounts/{accountId}'], ['post', '/accounts/{accountId}/archive'], ['get', '/mappings'], ['put', '/mappings/{kind}/{key}'], ['get', '/held-events'],
  ['get', '/years'], ['post', '/years/{year}/close'], ['post', '/years/{year}/reopen'],
  ['get', '/entries'], ['get', '/entries/{entryId}'], ['post', '/entries'], ['post', '/entries/{entryId}/reversal'], ...LEDGER_REPORT_PATHS,
] as const;

const keysOf = (base: string) => PATHS.map(([method, path]) => `${method.toUpperCase()} ${`${base}${path}`.replace(/\{([^}]+)\}/g, ':$1')}`);
export const GENERAL_LEDGER_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(keysOf(CLIENT_BASE));
/** Every endpoint this file adds: GENERAL_LEDGER off answers 404 for each. */
export const GENERAL_LEDGER_ENDPOINTS: ReadonlySet<string> = new Set([...keysOf(CLIENT_BASE), ...keysOf(PROFILE_BASE)]);

const SECURITY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const jsonResponse = <T extends z.ZodTypeAny>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const jsonBody = <T extends z.ZodTypeAny>(schema: T) => ({ required: true, content: { 'application/json': { schema } } });
const SINCE = ' MUT-1280 (epic MUT-1277). Additive since 1.523.0-mut1280.';
const DOOR_ERRORS = {
  402: errorResponse('ACCOUNTANT_PLAN_REQUIRED: this client is past the free client books'),
  403: errorResponse('LEDGER_ACCOUNTANT_ONLY (owners, co-owners, submitters, API keys, delegated tokens), or READ_ONLY_PROFILE: the accountant’s access does not write'),
  404: errorResponse('Not one of your clients, or this is off on this server (GENERAL_LEDGER)'),
};
const WRITE_ERRORS = {
  ...DOOR_ERRORS,
  409: errorResponse('LEDGER_BUSINESS_ONLY, SYSTEM_ACCOUNT, ACCOUNT_HAS_LINES, ACCOUNT_CODE_TAKEN, or CONFLICT with details.reason BOOKS_NOT_OPEN | BOOKS_OPEN | OPERATOR_OPENS | VERSION_MISMATCH | ACCOUNT_MAPPED | ACCOUNT_HAS_CHILDREN'),
  422: errorResponse('VALIDATION_FAILED or ACCOUNT_NOT_POSTABLE (details.reason ARCHIVED | GROUP | UNKNOWN | CONTROL)'),
};

export interface GeneralLedgerOptions {
  /** Tests only: books open ACTIVE with no history. Otherwise they wait in REPLAYING for MUT-1283's replay. */
  activateWithoutReplay?: boolean;
  /** MUT-1283 (GENERAL_LEDGER_ACCOUNTANT_OPEN): an accountant may open the books. Absent = only the operator does. */
  accountantOpens?: boolean;
}

export interface GeneralLedgerRouteOptions extends GeneralLedgerOptions {
  store: LedgerStore;
  /** The store beneath every guard: the Accountant plan check reads it. */
  baseStore: LedgerStore;
  accountantPlan?: AccountantPlanConfig;
}

const booksView = (books: GlBooks) => ({ status: books.status, homeCurrency: books.homeCurrency, template: books.template, activatedAt: books.activatedAt?.toISOString() ?? null, openingDate: books.openingDate });
/** How far the replay is: counts, and FAILED once it was given up (POST …/books starts it again). */
function replayView(job: BackgroundJob | null) {
  const { done, total, withoutRate, refused } = (job?.progress as ReplayProgress | null) ?? { done: 0, total: 0, withoutRate: 0, refused: 0 };
  return { status: job?.status ?? ('QUEUED' as const), done, total, withoutRate, refused };
}
const accountView = ({ id, code, nameAr, nameEn, nameHe, type, parentId, form6111Code, systemRole, allowManual, archivedAt, version }: GlAccount) => ({ id, code, nameAr, nameEn, nameHe, type, parentId, form6111Code, systemRole, allowManual, archivedAt: archivedAt?.toISOString() ?? null, version });

const SINCE_MANUAL = ' MUT-1286 (epic MUT-1277). Additive since 1.530.0-mut1286.';
const SINCE_JOURNAL = ' MUT-1281 (epic MUT-1277). Additive since 1.525.0-mut1281.';
function entrySummaryView(entry: GlEntryView, homeCurrency: string) {
  const { id, fiscalYear, number, entryDate, kind, reversalOfId, reversedById, memo, actorType } = entry;
  const total = entry.lines.reduce((sum, l) => sum + l.debitMinor, 0n);
  const source = entry.sourceType && entry.sourceId ? { type: entry.sourceType, id: entry.sourceId } : null;
  return { id, fiscalYear, number, entryDate, kind, source, documentId: entry.documentRef, reversalOfId, reversedById, memo, total: money(total, homeCurrency), homeCurrency, actorType, postedAt: entry.postedAt.toISOString() };
}
const money = (minor: bigint, currency: string) => formatMoney({ minor, currency: currency as Currency });
const entryView = (entry: GlEntryView, homeCurrency: string) => ({
  ...entrySummaryView(entry, homeCurrency),
  attachmentIds: entry.attachmentIds,
  lines: entry.lines.map(({ lineNo, accountId, debitMinor, creditMinor, originalMinor, originalCurrency, rate, rateSource, rateDate, customerId, vendorId, projectId, employeeId, paymentAccountId, memo }) => ({
    lineNo, accountId, debit: debitMinor > 0n ? money(debitMinor, homeCurrency) : null, credit: creditMinor > 0n ? money(creditMinor, homeCurrency) : null,
    originalAmount: money(originalMinor, originalCurrency), originalCurrency, rate, rateSource, rateDate, customerId, vendorId, projectId, employeeId, paymentAccountId, memo,
  })),
});

export function generalLedgerRoutes(options: GeneralLedgerRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore } = options;
  const deps = { store, baseStore, plan: options.accountantPlan ?? ACCOUNTANT_PLAN_OFF };
  const mayOpen = options.accountantOpens === true || options.activateWithoutReplay === true;
  const app = new OpenAPIHono<AppEnv>();
  mount(app, CLIENT_BASE);
  mount(app, PROFILE_BASE);
  return app;

  function mount(router: OpenAPIHono<AppEnv>, base: string): void {
    const byClient = base === CLIENT_BASE;
    const tags = ['General ledger'];
    const whose = byClient ? 'A client’s' : 'The selected profile’s';

    const actor = (c: Context<AppEnv>, need: 'read' | 'write'): Promise<LedgerActor> =>
      byClient ? accountantDoor(c, deps, c.req.param('profileId') as string, need) : Promise.resolve(bookkeeperDoor(c));
    /** The path's params: `profileId` on the client family, plus the route's own. */
    const request = <P extends z.ZodRawShape>(shape: P) => ({ params: z.object({ ...((byClient ? ProfileIdParamSchema.shape : {}) as typeof ProfileIdParamSchema.shape), ...shape }) });
    const audit = (c: Context<AppEnv>, who: LedgerActor, action: string, entityType: string, entityId: string, metadata: Record<string, string>) =>
      store.audit.append({ organizationId: who.organization.id, actorType: 'USER', actorId: who.userId, action, entityType, entityId, metadata: { ...metadata, as: who.as }, requestId: c.get('requestId') });
    /** Beneath the guard: the held events are the apps', posted now that their accounts are known. */
    const release = async (c: Context<AppEnv>, organizationId: string) => {
      const posted = await releaseHeldEvents(baseStore, organizationId, c.get('now')());
      for (const { provider, type } of posted) c.get('serverEventSink').emit('gl_partner_event_received', { provider: provider.toLowerCase(), type: type.replace('.', '_'), status: 'released' });
    };
    const accountId = (c: Context<AppEnv>) => LedgerAccountParamSchema.parse({ accountId: c.req.param('accountId') }).accountId;

    router.openapi(
      createRoute({ method: 'get', path: `${base}/books`, tags, summary: `${whose} books`, description: `Whether the books are open, their home currency and template; while their history is still being brought in, how far it is (MUT-1283).${SINCE}`, security: SECURITY, request: request({}), responses: { 200: jsonResponse('The books', LedgerBooksStateSchema), ...WRITE_ERRORS } }),
      async (c) => {
        const who = await actor(c, 'read');
        const { books } = await readChart(store, who.organization.id);
        const waiting = books?.status === 'REPLAYING';
        return c.json({ books: books ? booksView(books) : null, canOpen: !books && mayOpen, replay: waiting ? replayView(await baseStore.backgroundJobs.latest(who.organization.id, 'gl_replay')) : null }, 200);
      },
    );

    router.openapi(
      createRoute({ method: 'get', path: `${base}/books/preview`, tags, summary: 'What opening the books would bring in', description: 'Counts only; nothing is written. 409 CONFLICT reason BOOKS_OPEN once they are open, OPERATOR_OPENS while only the operator opens them. MUT-1288 (epic MUT-1277). Additive since 1.548.0-mut1288.', security: SECURITY, request: request({}), responses: { 200: jsonResponse('The counts', LedgerBooksPreviewSchema), ...WRITE_ERRORS } }),
      async (c) => {
        const who = await actor(c, 'write');
        if (!mayOpen) throw new ApiError('CONFLICT', 'The operator opens the books', { reason: 'OPERATOR_OPENS' });
        if ((await readChart(store, who.organization.id)).books) throw new ApiError('CONFLICT', 'The books are already open', { reason: 'BOOKS_OPEN' });
        return c.json(await previewReplay(baseStore, who.organization, c.get('now')()), 200);
      },
    );

    router.openapi(
      createRoute({
        method: 'post',
        path: `${base}/books`,
        tags,
        summary: 'Open the books',
        description: `Seeds the chart of the business type’s template and keeps the profile’s default currency as the home currency; it can’t change afterwards. The books start as REPLAYING: the profile’s history is brought in, in the background (GET tells how far), and then they are ACTIVE. Asked again while REPLAYING, it answers the same books and starts the work again if it had stopped. 409 CONFLICT reason OPERATOR_OPENS while only the operator may (MUT-1283). Audited general_ledger.books_opened.${SINCE}`,
        security: SECURITY,
        request: request({}),
        responses: { 201: jsonResponse('Opened', LedgerBooksSchema), ...WRITE_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'write');
        const at = c.get('now')();
        if (!mayOpen) throw new ApiError('CONFLICT', 'The operator opens the books', { reason: 'OPERATOR_OPENS' });
        const open = (await readChart(store, who.organization.id)).books;
        if (open?.status === 'REPLAYING') {
          await startReplay(baseStore, who.organization.id, at);
          return c.json(booksView(open), 201);
        }
        const books = await openBooks(store, who.organization, { at, status: options.activateWithoutReplay ? 'ACTIVE' : 'REPLAYING' });
        if (books.status === 'REPLAYING') await startReplay(baseStore, who.organization.id, at);
        await audit(c, who, 'general_ledger.books_opened', 'gl_books', who.organization.id, { template: books.template, homeCurrency: books.homeCurrency });
        c.get('serverEventSink').emit('gl_books_opened', { template: books.template.toLowerCase(), as: who.as });
        return c.json(booksView(books), 201);
      },
    );

    router.openapi(
      createRoute({ method: 'get', path: `${base}/accounts`, tags, summary: `${whose} chart of accounts`, description: `Every account, archived ones included, by code. Empty before the books are opened.${SINCE}`, security: SECURITY, request: request({}), responses: { 200: jsonResponse('The chart', LedgerAccountListSchema), ...WRITE_ERRORS } }),
      async (c) => {
        const who = await actor(c, 'read');
        const { accounts } = await readChart(store, who.organization.id);
        return c.json({ items: accounts.map(accountView) }, 200);
      },
    );

    router.openapi(
      createRoute({
        method: 'post',
        path: `${base}/accounts`,
        tags,
        summary: 'Add an account',
        description: `Codes are unique per profile. A parent groups accounts of its own type and takes no postings itself. Audited general_ledger.account_changed.${SINCE}`,
        security: SECURITY,
        request: { ...request({}), body: jsonBody(LedgerAccountCreateSchema) },
        responses: { 201: jsonResponse('Added', LedgerAccountSchema), ...WRITE_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'write');
        const account = await addAccount(store, who.organization.id, c.req.valid('json' as never) as z.infer<typeof LedgerAccountCreateSchema>);
        await audit(c, who, 'general_ledger.account_changed', 'gl_account', account.id, { change: 'added', code: account.code });
        return c.json(accountView(account), 201);
      },
    );

    router.openapi(
      createRoute({
        method: 'patch',
        path: `${base}/accounts/{accountId}`,
        tags,
        summary: 'Rename an account or set its form 6111 line',
        description: `Audited general_ledger.account_changed.${SINCE}`,
        security: SECURITY,
        middleware: [ifMatch()],
        request: { ...request(LedgerAccountParamSchema.shape), headers: IfMatchHeaderSchema, body: jsonBody(LedgerAccountPatchSchema) },
        responses: { 200: jsonResponse('Saved', LedgerAccountSchema), ...WRITE_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'write');
        const { account, changed } = await updateAccount(store, who.organization.id, accountId(c), c.get('expectedVersion'), c.req.valid('json' as never) as z.infer<typeof LedgerAccountPatchSchema>);
        if (changed) await audit(c, who, 'general_ledger.account_changed', 'gl_account', account.id, { change: 'edited', code: account.code });
        return c.json(accountView(account), 200);
      },
    );

    router.openapi(
      createRoute({
        method: 'delete',
        path: `${base}/accounts/{accountId}`,
        tags,
        summary: 'Delete an account nothing posted to',
        description: `A system account, one with journal lines, mapped records or accounts under it stays. Audited general_ledger.account_changed.${SINCE}`,
        security: SECURITY,
        middleware: [ifMatch()],
        request: { ...request(LedgerAccountParamSchema.shape), headers: IfMatchHeaderSchema },
        responses: { 204: { description: 'Deleted' }, ...WRITE_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'write');
        const account = await deleteAccount(store, who.organization.id, accountId(c), c.get('expectedVersion'));
        await audit(c, who, 'general_ledger.account_changed', 'gl_account', account.id, { change: 'deleted', code: account.code });
        return c.body(null, 204);
      },
    );

    router.openapi(
      createRoute({
        method: 'post',
        path: `${base}/accounts/{accountId}/archive`,
        tags,
        summary: 'Archive an account',
        description: `An archived account takes no new postings. A system account can’t be archived. Audited general_ledger.account_changed.${SINCE}`,
        security: SECURITY,
        middleware: [ifMatch()],
        request: { ...request(LedgerAccountParamSchema.shape), headers: IfMatchHeaderSchema },
        responses: { 200: jsonResponse('Archived', LedgerAccountSchema), ...WRITE_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'write');
        const { account, changed } = await archiveAccount(store, who.organization.id, accountId(c), c.get('expectedVersion'), c.get('now')());
        if (changed) await audit(c, who, 'general_ledger.account_changed', 'gl_account', account.id, { change: 'archived', code: account.code });
        return c.json(accountView(account), 200);
      },
    );

    router.openapi(
      createRoute({
        method: 'get',
        path: `${base}/mappings`,
        tags,
        summary: `${whose} mappings`,
        description: `Which account records post to, per kind: an expense category id, a payment account id, a VAT rate in basis points (or EXEMPT, ZERO), a payment method, or PROVIDER:event:role. Only mapped keys are listed; the rest post to their default account.${SINCE}`,
        security: SECURITY,
        request: { ...request({}), query: z.object({ kind: z.enum(MAPPING_KINDS).optional() }) },
        responses: { 200: jsonResponse('The mappings', LedgerMappingListSchema), ...WRITE_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'read');
        const kind = c.req.query('kind') as MappingKind | undefined;
        const { mappings } = await readChart(store, who.organization.id);
        return c.json({ items: mappings.filter((m) => !kind || m.kind === kind).map((m) => ({ kind: m.kind, key: m.key, accountId: m.accountId, version: m.version })) }, 200);
      },
    );

    router.openapi(
      createRoute({
        method: 'put',
        path: `${base}/mappings/{kind}/{key}`,
        tags,
        summary: 'Set or clear a mapping',
        description: `Applies to postings from now on; history is never re-posted. A PARTNER_EVENT mapping also posts the partner apps’ events that waited only for it (MUT-1290). If-Match: the version read (absent or 0 when unmapped). Audited general_ledger.mapping_changed.${SINCE}`,
        security: SECURITY,
        request: { ...request(LedgerMappingParamSchema.shape), body: jsonBody(LedgerMappingPutSchema) },
        responses: { 200: jsonResponse('Saved', LedgerMappingSchema), ...WRITE_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'write');
        const params = LedgerMappingParamSchema.safeParse({ kind: c.req.param('kind'), key: c.req.param('key') });
        if (!params.success) throw new ApiError('VALIDATION_FAILED', 'Unknown mapping kind or key', { field: 'kind' });
        const { kind, key } = params.data;
        const { accountId: target } = c.req.valid('json' as never) as { accountId: string | null };
        const { mapping, changed } = await putMapping(store, who.organization.id, { kind, key, accountId: target, expectedVersion: expectedVersionOf(c) });
        if (changed) await audit(c, who, 'general_ledger.mapping_changed', 'gl_mapping', who.organization.id, { kind, key, ...(mapping ? { accountId: mapping.accountId } : {}) });
        if (kind === 'PARTNER_EVENT' && mapping) await release(c, who.organization.id);
        return c.json({ kind, key, accountId: mapping?.accountId ?? null, version: mapping?.version ?? 0 }, 200);
      },
    );

    router.openapi(
      createRoute({
        method: 'get',
        path: `${base}/held-events`,
        tags,
        summary: `${whose} partner events waiting for an account`,
        description: 'What a connected app posted and the books hold back, oldest first, with the PARTNER_EVENT mapping keys each waits for: set them (PUT …/mappings/PARTNER_EVENT/{key}) and it posts. MUT-1290 (ADR-565). Additive since 1.542.0-mut1290.',
        security: SECURITY,
        request: request({}),
        responses: { 200: jsonResponse('The held events', LedgerHeldEventListSchema), ...WRITE_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'read');
        const held = await store.generalLedger.heldPartnerEvents(who.organization.id);
        return c.json({ items: held.map(({ id, provider, type, occurredOn, externalId, label, heldRoles, receivedAt }) => ({ id, provider, type, occurredOn, reference: { externalId, label }, roles: heldRoles, receivedAt: receivedAt.toISOString() })) }, 200);
      },
    );

    router.openapi(
      createRoute({
        method: 'get',
        path: `${base}/entries`,
        tags,
        summary: `${whose} journal`,
        description: `The journal entries, newest first. Entries are never edited: a correction is a reversal and a new entry.${SINCE_JOURNAL}`,
        security: SECURITY,
        request: { ...request({}), query: LedgerEntriesQuerySchema },
        responses: { 200: jsonResponse('A page of entries', LedgerEntryListSchema), ...DOOR_ERRORS, 409: errorResponse('LEDGER_BUSINESS_ONLY, or CONFLICT with details.reason BOOKS_NOT_OPEN'), 422: errorResponse('VALIDATION_FAILED') },
      }),
      async (c) => {
        const who = await actor(c, 'read');
        const { limit, cursor, ...filter } = c.req.valid('query' as never) as z.infer<typeof LedgerEntriesQuerySchema>;
        const homeCurrency = await homeCurrencyOf(who);
        const page = await store.generalLedger.listEntries(who.organization.id, filter, { limit: parseLimit(limit), cursor: cursor ? decodeEntryCursor(cursor) : null });
        return c.json({ items: page.items.map((e) => entrySummaryView(e, homeCurrency)), nextCursor: page.nextCursor ? encodeEntryCursor(page.nextCursor) : null }, 200);
      },
    );

    router.openapi(
      createRoute({
        method: 'get',
        path: `${base}/entries/{entryId}`,
        tags,
        summary: 'A journal entry with its lines',
        description: `The entry, its lines and the record behind it.${SINCE_JOURNAL}`,
        security: SECURITY,
        request: request(LedgerEntryParamSchema.shape),
        responses: { 200: jsonResponse('The entry', LedgerEntrySchema), ...DOOR_ERRORS, 409: errorResponse('LEDGER_BUSINESS_ONLY, or CONFLICT with details.reason BOOKS_NOT_OPEN'), 422: errorResponse('VALIDATION_FAILED') },
      }),
      async (c) => {
        const who = await actor(c, 'read');
        const homeCurrency = await homeCurrencyOf(who);
        const entry = await store.generalLedger.getEntry(who.organization.id, LedgerEntryParamSchema.parse({ entryId: c.req.param('entryId') }).entryId);
        if (!entry) throw new ApiError('NOT_FOUND', 'Entry not found');
        return c.json(entryView(entry, homeCurrency), 200);
      },
    );

    mountLedgerReports(router, { store, base, tags, security: SECURITY, actor: (c) => actor(c, 'read'), request: (query) => ({ ...request({}), query }) });

    // MUT-1286. A retry replays by its Idempotency-Key: the accountant's keys are their own, the Bookkeeper's the profile's.
    const keyed = (operation: string) => (byClient ? identityIdempotent(store, operation) : idempotent(store, operation));
    const author = (who: LedgerActor) => ({ actorType: who.as === 'accountant' ? ('ACCOUNTANT' as const) : ('USER' as const), actorId: who.userId });
    const POST_ERRORS = {
      ...DOOR_ERRORS,
      409: errorResponse('PERIOD_CLOSED (details.month), ALREADY_REVERSED, LEDGER_BUSINESS_ONLY, OPERATION_IN_PROGRESS, or CONFLICT with details.reason BOOKS_NOT_OPEN | NOT_MANUAL'),
      422: errorResponse('ENTRY_UNBALANCED (details.difference), CONTROL_ACCOUNT, ACCOUNT_ARCHIVED, ACCOUNT_NOT_POSTABLE, IDEMPOTENCY_KEY_REUSED or VALIDATION_FAILED; details.line is the line’s index'),
    };
    const written = async (c: Context<AppEnv>, who: LedgerActor, action: string, id: string) => {
      const homeCurrency = await homeCurrencyOf(who);
      const entry = (await store.generalLedger.getEntry(who.organization.id, id))!;
      await audit(c, who, action, 'gl_entry', id, { number: `${entry.fiscalYear}/${entry.number}`, entryDate: entry.entryDate });
      return c.json(entryView(entry, homeCurrency), 201);
    };

    router.openapi(
      createRoute({
        method: 'post',
        path: `${base}/entries`,
        tags,
        summary: 'Post a hand-written journal entry',
        description: `Debits must equal credits in the home currency. Control accounts (customers, suppliers, cheques and the like) take no hand-written lines. No edit and no delete: reverse it. Audited general_ledger.entry_posted.${SINCE_MANUAL}`,
        security: SECURITY,
        middleware: [keyed('generalLedger.postEntry')],
        request: { ...request({}), body: jsonBody(LedgerManualEntrySchema) },
        responses: { 201: jsonResponse('Posted', LedgerEntrySchema), ...POST_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'write');
        const input = c.req.valid('json' as never) as z.infer<typeof LedgerManualEntrySchema>;
        const entry = await store.generalLedger.manual(who.organization.id, (tx) => postManualEntry(tx, who.organization.id, input, author(who), c.get('now')()));
        c.get('serverEventSink').emit('gl_manual_entry_posted', { kind: 'manual', lines: entry.lines.length, has_attachment: (input.attachmentIds?.length ?? 0) > 0, as: who.as });
        return written(c, who, 'general_ledger.entry_posted', entry.id);
      },
    );

    router.openapi(
      createRoute({
        method: 'post',
        path: `${base}/entries/{entryId}/reversal`,
        tags,
        summary: 'Reverse a hand-written journal entry',
        description: `Posts the same lines with the sides swapped. Only a MANUAL entry: a record’s own entry follows the record. Audited general_ledger.entry_reversed.${SINCE_MANUAL}`,
        security: SECURITY,
        middleware: [keyed('generalLedger.reverseEntry')],
        request: { ...request(LedgerEntryParamSchema.shape), body: jsonBody(LedgerReversalSchema) },
        responses: { 201: jsonResponse('The reversal', LedgerEntrySchema), ...POST_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'write');
        const { entryId } = LedgerEntryParamSchema.parse({ entryId: c.req.param('entryId') });
        const { date } = c.req.valid('json' as never) as z.infer<typeof LedgerReversalSchema>;
        const entry = await store.generalLedger.manual(who.organization.id, (tx) => reverseManualEntry(tx, who.organization.id, entryId, date, author(who), c.get('now')()));
        c.get('serverEventSink').emit('gl_manual_entry_posted', { kind: 'reversal', lines: entry.lines.length, has_attachment: false, as: who.as });
        return written(c, who, 'general_ledger.entry_reversed', entry.id);
      },
    );

    const SINCE_YEARS = ' MUT-1285 (epic MUT-1277). Additive since 1.546.0-mut1285.';
    const yearOf = (c: Context<AppEnv>): number => {
      const parsed = LedgerYearParamSchema.safeParse({ year: c.req.param('year') });
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED', 'A year is four digits', { field: 'year' });
      return Number(parsed.data.year);
    };
    const years = async (organizationId: string) => {
      const read = await store.generalLedger.manual(organizationId, async (tx) => ({ items: await tx.closedYears(organizationId), next: await nextYear(tx, organizationId) }));
      const { closedThroughMonth } = (await store.organizations.getById(organizationId))!;
      return { items: read.items.map(({ year, closedAt, closingEntryId }) => ({ year, closedAt: closedAt.toISOString(), closingEntryId })), next: read.next, closedThrough: closedThroughMonth ?? null };
    };

    router.openapi(
      createRoute({
        method: 'get', path: `${base}/years`, tags, summary: `${whose} closed years`, description: `Oldest first, and the year to close next.${SINCE_YEARS}`, security: SECURITY, request: request({}),
        responses: { 200: jsonResponse('The years', LedgerYearsSchema), ...WRITE_ERRORS },
      }),
      async (c) => {
        const who = await actor(c, 'read');
        await homeCurrencyOf(who);
        return c.json(await years(who.organization.id), 200);
      },
    );

    router.openapi(
      createRoute({
        method: 'post',
        path: `${base}/years/{year}/close`,
        tags,
        summary: 'Close a year',
        description: `Posts one entry on 31 December that takes every income and expense account to zero against retained earnings; the next year starts at zero. Years close in order (409 CONFLICT reason YEAR_NOT_NEXT, details.next), once every month of the year is closed (409 YEAR_OPEN_MONTHS). Reports of the closed year still show its income and expenses. Audited general_ledger.year_closed.${SINCE_YEARS}`,
        security: SECURITY,
        request: request(LedgerYearParamSchema.shape),
        responses: { 200: jsonResponse('The years', LedgerYearsSchema), ...WRITE_ERRORS, 409: errorResponse('YEAR_OPEN_MONTHS, YEAR_CLOSED, LEDGER_BUSINESS_ONLY, or CONFLICT with details.reason YEAR_NOT_NEXT | BOOKS_NOT_OPEN | BOOKS_REPLAYING') },
      }),
      async (c) => {
        const who = await actor(c, 'write');
        const year = yearOf(c);
        const { entry } = await store.generalLedger.manual(who.organization.id, (tx) => closeYear(tx, who.organization.id, year, author(who), c.get('now')()));
        await audit(c, who, 'general_ledger.year_closed', 'gl_fiscal_year', who.organization.id, { year: String(year), ...(entry ? { entryId: entry.id } : {}) });
        c.get('serverEventSink').emit('gl_year_closed', { action: 'close', as: who.as });
        return c.json(await years(who.organization.id), 200);
      },
    );

    router.openapi(
      createRoute({
        method: 'post',
        path: `${base}/years/{year}/reopen`,
        tags,
        summary: 'Reopen the latest closed year',
        description: `Reverses its closing entry on 31 December; its months stay closed until they are reopened one by one (POST /v1/close/reopen). A reason is required. Audited general_ledger.period_reopened with the reason.${SINCE_YEARS}`,
        security: SECURITY,
        request: { ...request(LedgerYearParamSchema.shape), body: jsonBody(LedgerYearReopenSchema) },
        responses: { 200: jsonResponse('The years', LedgerYearsSchema), ...WRITE_ERRORS, 409: errorResponse('LEDGER_BUSINESS_ONLY, or CONFLICT with details.reason NOT_LATEST (details.closedThrough) | BOOKS_NOT_OPEN') },
      }),
      async (c) => {
        const who = await actor(c, 'write');
        const year = yearOf(c);
        const { reason } = c.req.valid('json' as never) as z.infer<typeof LedgerYearReopenSchema>;
        await store.generalLedger.manual(who.organization.id, (tx) => reopenYear(tx, who.organization.id, year, author(who), c.get('now')()));
        await audit(c, who, 'general_ledger.period_reopened', 'gl_fiscal_year', who.organization.id, { year: String(year), reason });
        c.get('serverEventSink').emit('gl_year_closed', { action: 'reopen', as: who.as });
        return c.json(await years(who.organization.id), 200);
      },
    );
  }

  async function homeCurrencyOf(who: LedgerActor): Promise<string> {
    const { books } = await readChart(store, who.organization.id);
    if (!books) throw booksNotOpen();
    return books.homeCurrency;
  }
}
