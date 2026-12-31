import { missingReceiptsOf } from '../reminders/missing.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { clientBooksOf } from '../accountants/grants.js';
import { assertClientReadable, type AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, clientCapOf, resolveAccountantPlan, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { ApiError } from '../errors.js';
import { notifyAccountantsPeriodReady } from '../vat-periods/period-ready-mail.js';
import { NO_EVENT_PUSH, pushAccountantsOf, pushOwnersOf, type EventPush } from '../push/event-push.js';
import { notifyOwnersReceiptsRequested } from '../vat-periods/receipts-requested-mail.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { SessionSettings } from '../auth/middleware.js';
import type { Mailer } from '../email/ports.js';
import type { Logger } from '../logger.js';
import { isBusinessProfile, ownedProfileOf } from '../personal-profile.js';
import { tallyMonths, type AuditEventInput, type LedgerStore, type Organization, type VatClientView, type VatPeriodRecord } from '../repositories/ports.js';
import {
  BOOKS_FIRST_YEAR,
  BooksYearQuerySchema,
  BooksYearSchema,
  ClientVatPeriodsResponseSchema,
  MissingReceiptsSchema,
  CurrentVatPeriodResponseSchema,
  ErrorEnvelopeSchema,
  ProfileIdParamSchema,
  ReviewVatPeriodRequestSchema,
  SetVatPeriodKindRequestSchema,
  SetVatPeriodKindResponseSchema,
  VatPeriodKeyParamSchema,
  VatPeriodViewSchema,
} from '../schemas.js';
import { stepFindings } from '../books/steps.js';
import { VAT_PERIOD_POLICY } from '../vat-periods/run.js';
import { effectiveKind, vatPackFor } from '../vat-periods/pack.js';
import { latestVatDetailed, type VatDetailedMonths } from '../vat-periods/detailed-report.js';
import { addDays, todayIn, type IsoDate } from '../dates.js';
import { fiscalYearOf } from '../budgets/months.js';
import { booksYearPeriods, isBooksPeriod } from '../vat-periods/books-year.js';
import { NO_VAT_VIEW } from '../reminders/period-view.js';
import type { VatPeriod } from '../vat-periods/types.js';

/** MUT-782: moved to vat-periods/pack.ts (MUT-1323: the core's detailed VAT report reads it too); kept here for its callers. */
export { effectiveKind };
import type { z } from '@hono/zod-openapi';

/**
 * MUT-782 (ADR-343): a client's VAT period and its "all receipts sent" state.
 *
 *   Client (session; owns the profile, else 403 NOT_OWNER; 404 when they can't see it):
 *     GET  /v1/profiles/{profileId}/vat-periods/current            the latest announced period, or null
 *     POST /v1/profiles/{profileId}/vat-periods/{periodKey}/done   all receipts sent (a repeat answers 200 and changes nothing);
 *                                                                  MUT-2519: any ended period Books lists, announced or not
 *     GET  /v1/profiles/{profileId}/books-year                     MUT-2519 (ADR-773): the financial year's periods, state and what is left in each
 *   Accountant (session; an ACTIVE grant on the profile, else 404). Never through a profile: ADR-245 refuses an
 *   accountant every write there, so these live under /v1/clients like Remove (ADR-343 amends ADR-245 d3):
 *     GET  /v1/clients/vat-periods                                     every active client's period and state, in one read
 *     PUT  /v1/clients/{profileId}/vat-period                          choose how often the client files
 *     POST /v1/clients/{profileId}/vat-periods/{periodKey}/review      confirm, or ask for more with a note
 *
 * The daily mail job is routes/vat-period-sweep.ts. A period moves OPEN → CLIENT_DONE → CONFIRMED; Ask for more sends it
 * to MORE_NEEDED and the client says Done again. Anything past CONFIRMED is 409 VAT_PERIOD_STATE. MUT-2519: confirming
 * tells the owners once (`period_taken`, push and bell).
 */

/** These name their profile in the path: no X-Mutaba3a-Profile. */
export const VAT_PERIOD_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/profiles/:profileId/vat-periods/current',
  'POST /v1/profiles/:profileId/vat-periods/:periodKey/done',
  'GET /v1/profiles/:profileId/books-year',
  'GET /v1/clients/vat-periods',
  'PUT /v1/clients/:profileId/vat-period',
  'POST /v1/clients/:profileId/vat-periods/:periodKey/review',
  'GET /v1/clients/:profileId/vat-periods/:periodKey/missing-receipts',
]);

/** Every endpoint this file adds: the dark-launch switch (VAT_PERIOD_REMINDERS off) answers 404 for each. */
export const VAT_PERIOD_ENDPOINTS: ReadonlySet<string> = VAT_PERIOD_ORGANIZATION_INDEPENDENT_ROUTES;

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const DAY_MS = 86_400_000;
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

type View = z.infer<typeof VatPeriodViewSchema>;

/** The period as the clients read it; null for a stored key the pack no longer reads. */
export function periodView(record: VatPeriodRecord, country: string | null): View | null {
  const periods = vatPackFor(country).vat.periods;
  const period = periods.fromKey(record.periodKey);
  if (!period) return null;
  return {
    periodKey: period.key,
    kind: period.kind,
    year: period.year,
    firstMonth: period.firstMonth,
    lastMonth: period.lastMonth,
    startDate: period.startDate,
    endDate: period.endDate,
    due: periods.dueDate(period),
    state: record.state,
    note: record.note,
    announcedAt: record.announcedAt.toISOString(),
    doneAt: record.doneAt?.toISOString() ?? null,
    askedCount: record.askedCount,
    missingCount: record.missingCount,
  };
}

/** MUT-2527: what the client handed over besides the period the desk shows, the oldest period first. */
export function earlierHandedOver(records: readonly VatPeriodRecord[], view: Pick<VatClientView, 'country' | 'latest'>): View[] {
  return records
    .filter((r) => r.periodKey !== view.latest?.periodKey)
    .flatMap((r) => periodView(r, view.country) ?? [])
    .sort((a, b) => a.endDate.localeCompare(b.endDate));
}

function audit(organizationId: string, actorId: string, action: string, periodKey: string | null, extra: Record<string, string> = {}, requestId: string | null = null): AuditEventInput {
  return { organizationId, actorType: 'USER', actorId, action, entityType: 'vat_period', entityId: null, metadata: { ...(periodKey ? { periodKey } : {}), ...extra }, requestId };
}

/**
 * `store` is the one routes get (beneath the principal guard for the caller's own acts); `baseStore` is the store under
 * every guard, which the plan check reads (`countActiveBefore` is operator-only), as authenticate() does.
 */
export function vatPeriodRoutes(options: { store: LedgerStore; baseStore: LedgerStore; /** BOOKS_CHECK: its findings count in Books by month (MUT-2519). */ booksCheck?: boolean; eventPush?: EventPush; accountantPlan?: AccountantPlanConfig; mail?: { mailer: Mailer; logger: Logger; settings: SessionSettings }; vatDetailed?: boolean }): OpenAPIHono<AppEnv> {
  const { store, baseStore } = options;
  const eventPush = options.eventPush ?? NO_EVENT_PUSH;
  const todayKey = (at: Date) => at.toISOString().slice(0, 10);
  const planConfig = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();

  /**
   * The accountant's ACTIVE grant on the profile, and readable under the Accountant plan (ADR-251: a client past the free
   * ones of a lapsed accountant is 402, as on every profile-scoped read); anything else is one 404, as if it did not exist.
   */
  /**
   * MUT-1323: each client's latest ended period whose detailed VAT report the accountant may download. The VAT view
   * already carries the issuer's country and business type; the profiles come in one read, so the desk stays a fixed
   * number of queries however many clients (ADR-343 d10).
   */
  async function vatDetailedOfClients(profileIds: readonly string[], views: Map<string, VatClientView>, now: Date): Promise<Map<string, VatDetailedMonths | null>> {
    const organizations = profileIds.length > 0 ? await store.organizations.getByIds(profileIds) : [];
    return new Map(
      organizations.map((organization) => {
        const view = views.get(organization.id);
        const issuer = view?.country && view.dealerType ? { country: view.country, dealerType: view.dealerType } : null;
        return [organization.id, view ? latestVatDetailed({ organization, issuer, kind: effectiveKind(view) }, todayIn(organization.timezone, now)) : null] as const;
      }),
    );
  }

  async function assertActiveAccountant(c: Context<AppEnv>, profileId: string): Promise<string> {
    const { user } = c.get('identity');
    const grant = await store.accountantGrants.findActive(user.id, profileId);
    if (!grant) throw new ApiError('NOT_FOUND', 'Not found');
    await assertClientReadable(baseStore, planConfig, grant, user.id, c.get('now')());
    return user.id;
  }

  /** The profile's view, and the period it names: unknown keys (never announced, or malformed) are 404. */
  async function periodOf(profileId: string, periodKey: string): Promise<{ view: VatClientView; record: VatPeriodRecord }> {
    const view = (await store.vatPeriods.viewsOf([profileId])).get(profileId);
    const record = vatPackFor(view?.country ?? null).vat.periods.fromKey(periodKey) ? await store.vatPeriods.recordOf(profileId, periodKey) : null;
    if (!view || !record) throw new ApiError('NOT_FOUND', 'Not found');
    return { view, record };
  }

  /**
   * MUT-2519: the ended period of this business a Done names that the daily sweep never recorded (it announces for ten
   * days only, and never a month of a yearly filer): one Books lists, or null.
   */
  async function unrecordedPeriodOf(organization: Organization, periodKey: string, today: IsoDate): Promise<{ view: VatClientView; period: VatPeriod } | null> {
    if (!isBusinessProfile(organization)) return null;
    const view = (await store.vatPeriods.viewsOf([organization.id])).get(organization.id);
    const periods = vatPackFor(view?.country ?? null).vat.periods;
    const period = periods.fromKey(periodKey);
    if (!view || !period || period.year < BOOKS_FIRST_YEAR || period.endDate >= today) return null;
    const [startMonth, records] = await Promise.all([store.budgets.fiscalStartOf(organization.id), store.vatPeriods.recordsOf(organization.id)]);
    return isBooksPeriod(period, { startMonth, kind: effectiveKind(view), recorded: new Set(records.map((r) => r.periodKey)), periods }) ? { view, period } : null;
  }

  const viewOrThrow = (record: VatPeriodRecord, country: string | null): View => {
    const view = periodView(record, country);
    if (!view) throw new ApiError('NOT_FOUND', 'Not found');
    return view;
  };

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/profiles/{profileId}/vat-periods/current',
      tags: ['VAT periods'],
      summary: 'The latest VAT period announced for this profile, and where it stands',
      description: 'MUT-782 (ADR-343). Null until the first period ends (or while the profile files no VAT). Owners only; an accountant reads the same through GET /v1/clients/vat-periods. Additive since 1.215.0-mut782.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: {
        200: { description: 'The period, or null', content: { 'application/json': { schema: CurrentVatPeriodResponseSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No such profile for you, or VAT period reminders are off on this server'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const organization = await ownedProfileOf(store, user.id, c.req.valid('param').profileId);
      const view = (await store.vatPeriods.viewsOf([organization.id])).get(organization.id);
      return c.json({ period: view?.latest ? periodView(view.latest, view.country) : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/profiles/{profileId}/vat-periods/{periodKey}/done',
      tags: ['VAT periods'],
      summary: 'All receipts for this period are sent',
      description: 'MUT-782 (ADR-343). OPEN or MORE_NEEDED becomes CLIENT_DONE. A repeat answers 200 and changes nothing. A confirmed period is 409 VAT_PERIOD_STATE. MUT-613 (since 1.247.0): this is the owner\'s "Send to my accountant": every accountant with an ACTIVE grant gets one mail (counts only, no amounts), at most one per period per day, unless they turned accountant notices off; a repeat the same day mails no one again, a repeat on a later day (after edits) does. With no ACTIVE accountant: 409 CONFLICT, details.reason NO_ACCOUNTANT, and nothing changes. MUT-2519 (since 1.609.0-mut2519): also any ended period GET /v1/profiles/{profileId}/books-year lists, announced or not; it never becomes the current period and starts no reminder. Before that, a period never announced was 404. Additive since 1.215.0-mut782.',
      security: SESSION_ONLY,
      request: { params: VatPeriodKeyParamSchema },
      responses: {
        200: { description: 'The period now', content: { 'application/json': { schema: VatPeriodViewSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No such profile or period for you, or VAT period reminders are off on this server'),
        409: errorResponse('VAT_PERIOD_STATE: the period is confirmed; or CONFLICT with details.reason NO_ACCOUNTANT (MUT-613)'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId, periodKey } = c.req.valid('param');
      const organization = await ownedProfileOf(store, user.id, profileId);
      const at = c.get('now')();
      const late = (await store.vatPeriods.recordOf(organization.id, periodKey)) ? null : await unrecordedPeriodOf(organization, periodKey, todayIn(organization.timezone, at));
      const { view } = late ?? (await periodOf(organization.id, periodKey));
      // MUT-613: "Send to my accountant" needs an accountant to send to; the apps route to the invite offer or the period download
      if (!(await store.accountantGrants.listByOrganization(organization.id)).some((g) => g.status === 'ACTIVE')) {
        throw new ApiError('CONFLICT', 'No accountant has access to this profile yet', { reason: 'NO_ACCOUNTANT' });
      }
      // MUT-2519: dated the day after it ended, not today, so an old month never becomes the current period; and no follow-up.
      if (late) await baseStore.vatPeriods.announce({ organizationId: organization.id, periodKey, at: new Date(`${addDays(late.period.endDate, 1)}T00:00:00Z`), followUpDueAt: null });
      const result = await store.vatPeriods.markDone({ organizationId: organization.id, periodKey, userId: user.id, at, audit: [audit(organization.id, user.id, 'vat_period.client_done', periodKey, {}, c.get('requestId'))] });
      if (result === 'not_found') throw new ApiError('NOT_FOUND', 'Not found');
      if (result === 'state') throw new ApiError('VAT_PERIOD_STATE', 'This period is already confirmed');
      const record = await store.vatPeriods.recordOf(organization.id, periodKey);
      // MUT-613: every accountant with access hears it, once a day at most (marking again after edits tells them again)
      if (options.mail) {
        await notifyAccountantsPeriodReady(
          { store: baseStore, mailer: options.mail.mailer, logger: options.mail.logger, pepper: options.mail.settings.pepper, portalOrigin: setupLinkOrigin(options.mail.settings.portalOrigin, c.req.url) },
          organization,
          periodKey,
          view.country,
          at,
        );
      }
      // MUT-617: and on their phones (the Done is once a day at most per accountant, like the mail).
      await pushAccountantsOf({ store: baseStore, eventPush }, organization.id, 'period_ready', { eventKey: `period-ready:${organization.id}:${periodKey}:${todayKey(at)}`, data: { profileId: organization.id, periodKey } }, at);
      return c.json(viewOrThrow(record!, view.country), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/profiles/{profileId}/books-year',
      tags: ['VAT periods'],
      summary: 'Books by month: the financial year’s periods, where each stands and what is left in it',
      description:
        'MUT-2519 (ADR-773). The twelve months of the financial year, or its six pairs for a business that files every two months; a pair is in the year its second month falls in. A month already recorded under another rhythm keeps that period. Hand one over with POST /v1/profiles/{profileId}/vat-periods/{periodKey}/done. Counts only, never an amount; nothing left is not required to hand over. Owners only. Additive since 1.609.0-mut2519.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, query: BooksYearQuerySchema },
      responses: {
        200: { description: 'The year', content: { 'application/json': { schema: BooksYearSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No such business for you (a personal profile has none), or VAT period reminders are off on this server'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const organization = await ownedProfileOf(store, user.id, c.req.valid('param').profileId);
      if (!isBusinessProfile(organization)) throw new ApiError('NOT_FOUND', 'Books are for business profiles', { reason: 'NOT_A_BUSINESS_PROFILE' });
      const today = todayIn(organization.timezone, c.get('now')());
      const [views, startMonth, records, grants, check] = await Promise.all([
        store.vatPeriods.viewsOf([organization.id]),
        store.budgets.fiscalStartOf(organization.id),
        store.vatPeriods.recordsOf(organization.id),
        store.accountantGrants.listByOrganization(organization.id),
        options.booksCheck ? store.booksCheck.latest(organization.id) : null,
      ]);
      const view = views.get(organization.id) ?? NO_VAT_VIEW;
      const kind = effectiveKind(view);
      const packPeriods = vatPackFor(view.country).vat.periods;
      const recordOf = new Map(records.map((r) => [r.periodKey, r]));
      const currentYear = fiscalYearOf(today.slice(0, 7), startMonth);
      const year = c.req.valid('query').year ?? currentYear;
      const periods = booksYearPeriods({ year, startMonth, kind, recorded: new Set(recordOf.keys()), periods: packPeriods });
      const range = { from: periods[0]!.startDate, to: periods.at(-1)!.endDate };
      const [needsReceipt, toCheck] = await Promise.all([store.expenses.needsReceiptByMonth(organization.id, range), store.expenseReceipts.toReviewByInvoiceMonth(organization.id, range)]);
      // Missing receipts and receipts to review are counted once, as needsReceipt and toCheck (MUT-2817).
      const findings = tallyMonths(stepFindings(check?.findings ?? [], { review: true, needsReceipt: true }).flatMap((f) => (f.subjectOn ? [f.subjectOn] : [])));
      const files = kind === 'MONTHLY' || kind === 'BIMONTHLY';
      const closed = organization.closedThroughMonth ?? null;
      return c.json(
        {
          year,
          startMonth,
          currentYear,
          hasAccountant: grants.some((g) => g.status === 'ACTIVE'),
          undatedToCheck: toCheck.undated,
          periods: periods.map((p) => {
            const record = recordOf.get(p.key);
            const lastMonth = p.endDate.slice(0, 7);
            const inPeriod = (counts: ReadonlyMap<string, number>) => [...new Set([p.startDate.slice(0, 7), lastMonth])].reduce((n, m) => n + (counts.get(m) ?? 0), 0);
            const open = { toCheck: inPeriod(toCheck.months), needsReceipt: inPeriod(needsReceipt), booksCheck: inPeriod(findings) };
            return {
              periodKey: p.key,
              kind: p.kind === 'BIMONTHLY' ? ('BIMONTHLY' as const) : ('MONTHLY' as const),
              year: p.year,
              firstMonth: p.firstMonth,
              lastMonth: p.lastMonth,
              startDate: p.startDate,
              endDate: p.endDate,
              ended: p.endDate < today,
              due: files ? packPeriods.dueDate(p) : null,
              state: record?.state ?? null,
              note: record?.note ?? null,
              doneAt: record?.doneAt?.toISOString() ?? null,
              reviewedAt: record?.reviewedAt?.toISOString() ?? null,
              closed: closed !== null && lastMonth <= closed,
              open: { ...open, total: open.toCheck + open.needsReceipt + open.booksCheck },
            };
          }),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/vat-periods',
      tags: ['VAT periods'],
      summary: 'Your active clients: how often each files VAT, and where its latest period stands',
      description: 'MUT-782 (ADR-343). One read for the whole desk (a fixed number of queries however many clients). MUT-2527 (since 1.615.0-mut2527): `handedOver` lists the earlier periods a client handed over that you have not taken. Ended and closing clients, and those past the free client books of a lapsed Accountant plan (ADR-251), are not listed. Additive since 1.215.0-mut782.',
      security: SESSION_ONLY,
      responses: {
        200: { description: 'One item per active client', content: { 'application/json': { schema: ClientVatPeriodsResponseSchema } } },
        404: errorResponse('VAT period reminders are off on this server'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      // The same rows as GET /v1/clients: active, not closing, and readable under the plan (ADR-249, ADR-251).
      const plan = planConfig.on ? resolveAccountantPlan(user.id, await store.billing.factsFor({ ownerUserIds: [user.id], organizationIds: [] }), c.get('now')()) : null;
      const books = await clientBooksOf(store, user.id, plan ? clientCapOf(plan, planConfig) : null, undefined, undefined, false, c.get('accountantOffice'));
      const profileIds = books.rows.filter((r) => r.status === 'active' && !r.needsPlan).map((r) => r.profileId);
      const [views, handedOver] = await Promise.all([store.vatPeriods.viewsOf(profileIds), store.vatPeriods.handedOverOf(profileIds)]);
      const detailed = options.vatDetailed ? await vatDetailedOfClients(profileIds, views, c.get('now')()) : new Map<string, VatDetailedMonths | null>();
      return c.json(
        {
          items: profileIds.flatMap((profileId) => {
            const view = views.get(profileId);
            return view ? [{ profileId, kind: effectiveKind(view), chosenKind: view.chosenKind, setBy: view.setBy, recordsDueDay: view.recordsDueDay, period: view.latest ? periodView(view.latest, view.country) : null, handedOver: earlierHandedOver(handedOver.get(profileId) ?? [], view), vatDetailed: detailed.get(profileId) ?? null }] : [];
          }),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/clients/{profileId}/vat-period',
      tags: ['VAT periods'],
      summary: 'Choose how often this client files VAT',
      description: 'MUT-782 (ADR-343). Applies from the next period that ends; periods already announced keep their state. NONE stops the reminders. Additive since 1.215.0-mut782.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: SetVatPeriodKindRequestSchema } } } },
      responses: {
        200: { description: 'The kind now chosen', content: { 'application/json': { schema: SetVatPeriodKindResponseSchema } } },
        402: errorResponse('ACCOUNTANT_PLAN_REQUIRED: this client is past the free client books'),
        404: errorResponse('Not one of your clients, or VAT period reminders are off on this server'),
      },
    }),
    async (c) => {
      const { profileId } = c.req.valid('param');
      const { kind } = c.req.valid('json');
      const userId = await assertActiveAccountant(c, profileId);
      await store.vatPeriods.setKind({ organizationId: profileId, kind, userId, at: c.get('now')(), audit: [audit(profileId, userId, 'vat_period.kind_set', null, { kind }, c.get('requestId'))] });
      return c.json({ kind }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/{profileId}/vat-periods/{periodKey}/missing-receipts',
      tags: ['VAT periods'],
      summary: 'How many of this client’s expenses in the period lack a receipt',
      description: 'MUT-614 (since 1.249.0): the number Ask for missing receipts starts from, so the desk can preview exactly what the owner will receive. A count, never an expense or an amount. An ACTIVE grant on the profile, else 404.',
      security: SESSION_ONLY,
      request: { params: VatPeriodKeyParamSchema },
      responses: {
        200: { description: 'The count', content: { 'application/json': { schema: MissingReceiptsSchema } } },
        402: errorResponse('ACCOUNTANT_PLAN_REQUIRED: this client is past the free client books'),
        404: errorResponse('Not one of your clients, no such period, or VAT period reminders are off on this server'),
      },
    }),
    async (c) => {
      const { profileId, periodKey } = c.req.valid('param');
      await assertActiveAccountant(c, profileId);
      const { view } = await periodOf(profileId, periodKey);
      const period = vatPackFor(view.country).vat.periods.fromKey(periodKey);
      const [counts] = period ? await baseStore.reminders.periodCounts(profileId, [period]) : [undefined];
      return c.json({ count: missingReceiptsOf(counts) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/vat-periods/{periodKey}/review',
      tags: ['VAT periods'],
      summary: 'Confirm that the receipts are all in, or ask the client for more',
      description: 'MUT-782 (ADR-343). From any state but CONFIRMED. Ask for more takes an optional note (200 characters), re-opens the client\'s reminder five days out, and lets the client say Done again. MUT-614 (since 1.249.0): Ask for more is "Ask for missing receipts": `missingCount` names how many (default: the period\'s expenses without a receipt), at most two asks per period (409 CONFLICT, details.reason ASK_LIMIT on the third), and every owner of the profile gets one mail from the accountant\'s name (counts only, no amounts) unless they turned accountant notices off. MUT-2519 (since 1.609.0-mut2519): confirming tells every owner once, a `period_taken` push and bell row, no mail. Additive since 1.215.0-mut782.',
      security: SESSION_ONLY,
      request: { params: VatPeriodKeyParamSchema, body: { required: true, content: { 'application/json': { schema: ReviewVatPeriodRequestSchema } } } },
      responses: {
        200: { description: 'The period now', content: { 'application/json': { schema: VatPeriodViewSchema } } },
        402: errorResponse('ACCOUNTANT_PLAN_REQUIRED: this client is past the free client books'),
        404: errorResponse('Not one of your clients, no such period, or VAT period reminders are off on this server'),
        409: errorResponse('VAT_PERIOD_STATE: the period is already confirmed; or CONFLICT with details.reason ASK_LIMIT (MUT-614)'),
      },
    }),
    async (c) => {
      const { profileId, periodKey } = c.req.valid('param');
      const { decision, note, missingCount: askedFor } = c.req.valid('json');
      const userId = await assertActiveAccountant(c, profileId);
      const { view } = await periodOf(profileId, periodKey);
      const at = c.get('now')();
      const asking = decision === 'MORE_NEEDED';
      // MUT-614: the ask names how many receipts are missing: what the accountant typed, else the period's expenses without one
      let missingCount: number | null = null;
      if (asking) {
        const period = vatPackFor(view.country).vat.periods.fromKey(periodKey);
        const [counts] = period ? await baseStore.reminders.periodCounts(profileId, [period]) : [undefined];
        missingCount = askedFor ?? missingReceiptsOf(counts);
      }
      const result = await store.vatPeriods.review({
        organizationId: profileId,
        periodKey,
        userId,
        decision,
        note: asking && note ? note : null,
        missingCount,
        at,
        followUpDueAt: asking ? new Date(at.getTime() + VAT_PERIOD_POLICY.followUpAfterDays * DAY_MS) : null,
        audit: [audit(profileId, userId, asking ? 'vat_period.more_needed' : 'vat_period.confirmed', periodKey, {}, c.get('requestId'))],
      });
      if (result === 'not_found') throw new ApiError('NOT_FOUND', 'Not found');
      if (result === 'state') throw new ApiError('VAT_PERIOD_STATE', 'This period is already confirmed');
      if (result === 'limit') throw new ApiError('CONFLICT', 'You have already asked twice for this period', { reason: 'ASK_LIMIT' });
      const record = await store.vatPeriods.recordOf(profileId, periodKey);
      // MUT-614: the owner hears it from the accountant's name, once per ask
      if (asking && options.mail && record) {
        const accountant = await baseStore.users.getById(userId);
        const organization = await baseStore.organizations.getById(profileId);
        if (accountant && organization) {
          await notifyOwnersReceiptsRequested(
            { store: baseStore, mailer: options.mail.mailer, logger: options.mail.logger, pepper: options.mail.settings.pepper, portalOrigin: setupLinkOrigin(options.mail.settings.portalOrigin, c.req.url) },
            { organization, periodKey, country: view.country, accountant, count: record.missingCount ?? 0, note: note ? note : null, askNumber: record.askedCount },
          );
        }
      }
      // MUT-617: and on the owners' phones, once per ask.
      if (asking && record) await pushOwnersOf({ store: baseStore, eventPush }, profileId, 'receipts_asked', { eventKey: `receipts-asked:${profileId}:${periodKey}:${record.askedCount}`, data: { profileId, periodKey } }, c.get('now')());
      // MUT-2519: their accountant took it. CONFIRMED is final, so this happens once a period.
      if (!asking) await pushOwnersOf({ store: baseStore, eventPush }, profileId, 'period_taken', { eventKey: `period-taken:${profileId}:${periodKey}`, data: { profileId, periodKey } }, at);
      return c.json(viewOrThrow(record!, view.country), 200);
    },
  );

  return app;
}
