import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp } from '../auth/sessions.js';
import { choiceForSwitch, mailProfilesOf } from '../billing/monthly-summary.js';
import { coveredProfilesOf, MONTHLY_SUMMARY_DAILY_SENDS, runMonthlySummaryMail } from '../billing/monthly-summary-mail.js';
import type { CheckoutGateway } from '../billing/stripe/checkout-gateway.js';
import type { ServerEvents } from '../analytics/server-events.js';
import { clientSurfaceOf, marketingEmailOf, setMarketingEmail, type MarketingEmailSource } from '../consent/marketing-email.js';
import type { ConsentEventSurface } from '../repositories/ports.js';
import type { PlanGateway } from '../billing/stripe/plan-gateway.js';
import { offerCatalogsOf } from '../billing/yearly-switch-line.js';
import { verifyMailOffToken } from '../email/mail-off-token.js';
import { CATEGORY_OF, isCategoryMail, MAIL_OF, mailWanted, verifyUnsubscribeToken } from '../email/unsubscribe.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { RateLimiter } from '../rate-limit.js';
import { guideProfilesOf, isGuideOwner } from '../weekly-guide/audience.js';
import type { LedgerStore, MailCategory, UserRecord } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, MailCategoryOffRequestSchema, MailCategoryStateSchema, MailOffRequestSchema, MailPrefChangeSchema, MailPrefsSchema, MarketingOffRequestSchema, MonthlySummaryMailChangeSchema, MonthlySummaryMailRunSchema, MonthlySummaryMailSchema, MonthlySummaryMailSummarySchema, OfferMailSchema, TrialMailRequestSchema, UnsubscribedSchema, UnsubscribeQuerySchema } from '../schemas.js';

/**
 * MUT-535 (plan D6–D8, D12, D13; ADR-259): the monthly summary mail's doors.
 *
 *   POST /jobs/v1/billing/monthly-summary-mail     Cloud Scheduler, days 1–7, X-Job-Token: counts only
 *   POST /admin/v1/billing/monthly-summary-mail    the operator (`npm run billing:monthly-summary-mail [-- --dry-run]`)
 *   GET|PATCH /v1/me/monthly-summary-mail          You › Account's switch (a session)
 *   POST /v1/mail-preferences/monthly-summary      the mail's opt-out page (public; the signed token is the credential)
 *   POST /v1/mail-preferences/offers               ADR-279: the same page for promotional mail (the come-back offer)
 *   POST /v1/mail-preferences/unsubscribe          ADR-279: a mail client's one-click unsubscribe (RFC 8058), any opt-out mail
 *   GET|PUT /v1/me/mail-prefs                      MUT-615: You › Notifications' Email group (a session)
 *   POST /v1/mail-preferences/category             MUT-615: the opt-out page of an accountant notice, a period notice or the check-in mail
 *   POST /v1/mail-preferences/marketing-off        MUT-2053: the weekly guide's opt-out page, "Stop all marketing mail"
 *
 * Without Stripe the run still mails, with no yearly line (D9).
 */
export const MONTHLY_SUMMARY_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/me/monthly-summary-mail', 'PATCH /v1/me/monthly-summary-mail', 'GET /v1/me/mail-prefs', 'PUT /v1/me/mail-prefs']);

export interface MonthlySummaryMailRouteOptions {
  /** The unguarded store: the job and the token door act for no session. */
  store: LedgerStore;
  /** The guarded store, for You › Account's switch (a session's own identity row). */
  sessionStore: LedgerStore;
  mailer: Mailer;
  logger: Logger;
  settings: SessionSettings;
  /** The sign-in IP limiter, under its own key, for the public opt-out door. */
  ipLimiter: RateLimiter;
  checkout: CheckoutGateway | null;
  plan: PlanGateway | null;
  /** ADR-811 (PAYMENTS_OPEN): absent = closed: no yearly line. */
  paymentsOpen?: boolean;
  /** MONTHLY_SUMMARY_DAILY_SENDS (D12). */
  sendBudget?: number;
  /** Production: refuse a real operator run whose links would point at a loopback origin (the trial mail's R11). */
  refuseLoopbackLinks: boolean;
  /** MUT-2318 (ADR-724): where `marketing_email_consent_changed` goes. Absent = nowhere. */
  serverEvents?: ServerEvents;
  /** MUT-2053 (WEEKLY_GUIDE_MAIL): off, `weeklyGuide` reads null and no app shows the switch. Its links and one-click work either way. */
  weeklyGuide: boolean;
  /** MUT-2525 (APPROVAL_NOTICES): the approval notices' switch in mail-prefs; off, the answer has no `teamNotices`. */
  teamNotices: boolean;
}

const LOOPBACK = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const SESSION = [{ session: [] }, { deviceSession: [] }];

export function monthlySummaryMailRoutes(options: MonthlySummaryMailRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const { store, settings } = options;

  const run = (requestUrl: string, now: Date, dryRun: boolean, invoicingForAll: boolean, malafatFirmIssuing = false) => {
    const origin = setupLinkOrigin(settings.portalOrigin, requestUrl).replace(/\/+$/, '');
    if (!dryRun && options.refuseLoopbackLinks && LOOPBACK.test(origin)) {
      throw new ApiError('LINK_ORIGIN_LOOPBACK', 'These mails would link to a local address; set PORTAL_ORIGIN or call the service by its public URL', { origin });
    }
    const { checkout, plan } = options;
    return runMonthlySummaryMail({
      store,
      mailer: options.mailer,
      logger: options.logger,
      now,
      portalOrigin: origin,
      pepper: settings.pepper,
      stripe: options.paymentsOpen && checkout && plan ? { catalog: () => offerCatalogsOf(checkout), plan } : null,
      dryRun,
      invoicingForAll,
      malafatFirmIssuing,
      sendBudget: options.sendBudget ?? MONTHLY_SUMMARY_DAILY_SENDS,
    });
  };

  /** D7: what the switch shows, from the same covered profiles the run reads. */
  const switchView = async (on: LedgerStore, user: UserRecord, now: Date) => ({ on: mailProfilesOf(user.monthlySummaryMail, await coveredProfilesOf(on, user.id, now)).length > 0 });

  /** D7 (R5): what turning it on or off stores, then what the switch now shows. */
  const setSwitch = async (on: LedgerStore, userId: string, switchOn: boolean, now: Date) => {
    const choice = choiceForSwitch(switchOn, await coveredProfilesOf(on, userId, now));
    const user = await on.users.setMonthlySummaryMail(userId, choice, now);
    if (!user) throw new ApiError('NOT_FOUND', 'No such person');
    options.logger.info({ userId, monthlySummaryMail: choice ?? 'DEFAULT' }, 'monthly summary choice changed');
    return switchView(on, user, now);
  };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/billing/monthly-summary-mail',
      tags: ['Billing'],
      summary: 'Monthly summary mails (Cloud Scheduler, days 1–7)',
      description:
        'MUT-535 (ADR-259). Mails each person who pays or trials, in their language, one summary of the month before: per profile their plan ' +
        'covers and per currency, what came in, what is still owed and what is overdue, read as Reports reads them. Sends at most ' +
        '`MONTHLY_SUMMARY_DAILY_SENDS` per run and stops at the first mail the daily cap refuses; each person is mailed once a month. Answers ' +
        'counts only. Always 200 once it ran; `incomplete` means the next run continues.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: MonthlySummaryMailSummarySchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        503: errorResponse('JOBS_NOT_CONFIGURED'),
      },
    }),
    async (c) => c.json((await run(c.req.url, c.get('now')(), false, c.get('invoicingForAll'), c.get('malafatFirmIssuing'))).summary, 200),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/billing/monthly-summary-mail',
      tags: ['Admin'],
      summary: 'Run the monthly summary mails now, or see who they would mail',
      description:
        'The same run as the job, for the operator, with one row per person looked at: how many panels it mails, or why not. `dryRun` mails ' +
        'and writes nothing (it doesn’t post due installments, so owed can lag by them). In production a real run whose links would point at a ' +
        'local address is refused (409 LINK_ORIGIN_LOOPBACK).',
      security: [{ adminToken: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: TrialMailRequestSchema } } } },
      responses: {
        200: { description: 'The run', content: { 'application/json': { schema: MonthlySummaryMailRunSchema } } },
        401: errorResponse('Missing or invalid admin token'),
        409: errorResponse('LINK_ORIGIN_LOOPBACK'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const { dryRun } = c.req.valid('json');
      return c.json(await run(c.req.url, c.get('now')(), dryRun, c.get('invoicingForAll'), c.get('malafatFirmIssuing')), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/monthly-summary-mail',
      tags: ['Sessions'],
      summary: 'Whether the monthly summary mail reaches you (MUT-535)',
      description: '`on` is true when next month’s run would mail you, given a month with something to show: you haven’t turned it off and your plan covers a profile (Malafat-covered profiles only if you turned it on yourself). Person-level: no X-Mutaba3a-Profile.',
      security: SESSION,
      responses: {
        200: { description: 'The switch', content: { 'application/json': { schema: MonthlySummaryMailSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
      },
    }),
    async (c) => c.json(await switchView(options.sessionStore, c.get('identity').user, c.get('now')()), 200),
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/me/monthly-summary-mail',
      tags: ['Sessions'],
      summary: 'Turn the monthly summary mail on or off (MUT-535)',
      description:
        'Off stops it. On returns to the default (every profile your plan covers except Malafat-covered ones), or includes Malafat-covered ' +
        'profiles when they are all you have. Idempotent, so no Idempotency-Key; writes no audit row (a preference, not an event a firm sees).',
      security: SESSION,
      request: { body: { required: true, content: { 'application/json': { schema: MonthlySummaryMailChangeSchema } } } },
      responses: {
        200: { description: 'The switch now', content: { 'application/json': { schema: MonthlySummaryMailSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
        422: errorResponse('Invalid body'),
      },
    }),
    async (c) => c.json(await setSwitch(options.sessionStore, c.get('identity').user.id, c.req.valid('json').on, c.get('now')()), 200),
  );

  /** The opt-out page is the one caller: same origin only, then the client address's budget, before the token is read. */
  async function publicGuard(c: Context<AppEnv>): Promise<Date> {
    if (!isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Open the link from the MTB3A portal itself');
    const now = c.get('now')();
    const ip = await options.ipLimiter.check(`mail-off:${requestClientIp((name) => c.req.header(name), settings)}`, now);
    if (!ip.allowed) {
      c.header('Retry-After', String(ip.retryAfterSeconds));
      throw new ApiError('RATE_LIMITED', 'Too many attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
    }
    return now;
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/mail-preferences/monthly-summary',
      tags: ['Sessions'],
      summary: 'Turn the monthly summary mail off (or back on) from its link (MUT-535)',
      description:
        'D8: the token from the mail link’s fragment, in the body; it names one person and does nothing but this switch. The page asks for a ' +
        'press first, so a link scanner opening the mail changes nothing. An unknown or voided token (the session pepper rotated) answers 404.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: MailOffRequestSchema } } } },
      responses: {
        200: { description: 'The switch now', content: { 'application/json': { schema: MonthlySummaryMailSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: the link no longer works'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await publicGuard(c);
      const { token, on } = c.req.valid('json');
      const userId = verifyMailOffToken(settings.pepper, token);
      const person = userId ? await store.users.getById(userId) : null;
      if (!person || person.status !== 'ACTIVE') throw new ApiError('NOT_FOUND', 'This link no longer works');
      return c.json(await setSwitch(store, person.id, on, now), 200);
    },
  );

  /** ADR-279: the person a token names, if they are active; anything else is a link that no longer works. */
  async function personOf(token: string) {
    const userId = verifyMailOffToken(settings.pepper, token);
    const person = userId ? await store.users.getById(userId) : null;
    if (!person || person.status !== 'ACTIVE') throw new ApiError('NOT_FOUND', 'This link no longer works');
    return person;
  }

  /**
   * MUT-2318 (ADR-724): the come-back offer's switch and the Product news switch are one consent, marketing_email; both
   * write it (with its history) and read it. `offerMail` and `mailPrefs.productNews` are no longer read or written.
   */
  const setMarketing = async (on: LedgerStore, userId: string, wanted: boolean, source: MarketingEmailSource, surface: ConsentEventSurface, now: Date) => {
    const result = await setMarketingEmail(on, userId, { on: wanted, source, surface, at: now }, options.serverEvents);
    options.logger.info({ userId, marketingEmail: result.on ? 'IN' : 'OUT', source, changed: result.changed }, 'marketing email choice changed');
    return result.on;
  };

  const setOffers = async (userId: string, wanted: boolean, now: Date) => ({ on: await setMarketing(store, userId, wanted, 'unsubscribe', 'email', now) });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/mail-preferences/offers',
      tags: ['Sessions'],
      summary: 'Turn promotional mail off (or back on) from its link (ADR-279)',
      description:
        'Since 1.140.0. The come-back offer’s unsubscribe page: the token from the link’s fragment, as the monthly summary’s. It switches only ' +
        'promotional mail; mail about the account keeps coming. An unknown or voided token answers 404.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: MailOffRequestSchema } } } },
      responses: {
        200: { description: 'Promotional mail now', content: { 'application/json': { schema: OfferMailSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: the link no longer works'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await publicGuard(c);
      const { token, on } = c.req.valid('json');
      return c.json(await setOffers((await personOf(token)).id, on, now), 200);
    },
  );

  /**
   * MUT-615: the reminder mail categories. `off` is stored; the answer says what the person now gets. MUT-2318: Product
   * news is marketing_email (`via` says where the change came from: a signed-in switch or a mail's link).
   */
  const setCategory = async (on: LedgerStore, userId: string, category: MailCategory, off: boolean, now: Date, via: { source: MarketingEmailSource; surface: ConsentEventSurface }) => {
    if (category === 'productNews') return { category, on: await setMarketing(on, userId, !off, via.source, via.surface, now) };
    const user = await on.users.setMailCategory(userId, category, off, now);
    if (!user) throw new ApiError('NOT_FOUND', 'No such person');
    options.logger.info({ userId, category, mail: off ? 'OFF' : 'ON' }, 'mail category changed');
    if (category === 'weeklyGuide' && off && via.source === 'unsubscribe') await dateGuideOptOut(userId, now);
    return { category, on: mailWanted(user.mailPrefs, category) };
  };
  /** MUT-2053: a stored switch has no date, and Operator › Mail counts who left within days of a mail. Counting never fails the opt-out. */
  async function dateGuideOptOut(userId: string, at: Date): Promise<void> {
    try {
      await store.mailMeasurement.markOptedOut({ userId, mail: MAIL_OF.weeklyGuide, at });
    } catch (err) {
      options.logger.warn({ err, userId }, 'weekly guide opt-out not dated');
    }
  }
  /** MUT-2053: the weekly guide's switch; null while the mail is off here, or for someone it never goes to. */
  const weeklyGuideView = async (user: UserRecord) => {
    if (!options.weeklyGuide) return null;
    const person = await store.productNews.guidePersonOf(user.id);
    return person && isGuideOwner(person, await guideProfilesOf(store, user.id)) ? { on: !person.optedOut } : null;
  };
  const prefsView = async (user: UserRecord, marketingEmail: boolean) => ({
    accountantNotices: { on: mailWanted(user.mailPrefs, 'accountantNotices') },
    periodNotices: { on: mailWanted(user.mailPrefs, 'periodNotices') },
    dailyCheckin: { on: mailWanted(user.mailPrefs, 'dailyCheckin') },
    pilotEnd: { on: mailWanted(user.mailPrefs, 'pilotEnd') },
    // MUT-1233: the monthly product-news email's own switch. MUT-2318 (ADR-724): it shows marketing_email (no answer = off).
    productNews: { on: marketingEmail },
    documentNotices: { on: mailWanted(user.mailPrefs, 'documentNotices') },
    weeklyGuide: await weeklyGuideView(user),
    ...(options.teamNotices ? { teamNotices: { on: mailWanted(user.mailPrefs, 'teamNotices') } } : {}),
  });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/me/mail-prefs',
      tags: ['Sessions'],
      summary: 'Which reminder mail categories reach you (MUT-615)',
      description: 'Since 1.248.0. Accountant notices, period notices, the daily check-in mail, the pilot-end series and (MUT-1233) the monthly product news; each `on` unless you turned it off. The monthly summary keeps `/v1/me/monthly-summary-mail`; account, security and billing mail have no switch. Person-level: no X-Mutaba3a-Profile.',
      security: SESSION,
      responses: {
        200: { description: 'The categories', content: { 'application/json': { schema: MailPrefsSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
      },
    }),
    async (c) => {
      const userId = c.get('identity').user.id;
      return c.json(await prefsView((await options.sessionStore.users.getById(userId)) ?? c.get('identity').user, await marketingEmailOf(options.sessionStore, userId)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/me/mail-prefs',
      tags: ['Sessions'],
      summary: 'Turn a reminder mail category on or off (MUT-615)',
      description: 'Since 1.248.0. Idempotent, so no Idempotency-Key; writes no audit row (a preference). Answers the category and whether it is on now.',
      security: SESSION,
      request: { body: { required: true, content: { 'application/json': { schema: MailPrefChangeSchema } } } },
      responses: {
        200: { description: 'The category now', content: { 'application/json': { schema: MailCategoryStateSchema } } },
        401: errorResponse('No valid session'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED or CROSS_SITE_REQUEST'),
        422: errorResponse('Invalid body'),
      },
    }),
    async (c) => {
      const { category, on } = c.req.valid('json');
      return c.json(await setCategory(options.sessionStore, c.get('identity').user.id, category, !on, c.get('now')(), { source: 'settings', surface: clientSurfaceOf(c.req.header('x-app-platform')) }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/mail-preferences/category',
      tags: ['Sessions'],
      summary: 'Turn a reminder mail category off (or back on) from its link (MUT-615)',
      description:
        'Since 1.248.0. The mail-off page of an accountant notice, a period notice or the daily check-in mail: the token from the link’s fragment ' +
        '(the same signed mail-off token), and the category the link names. It switches only that category; mail about the account keeps coming. ' +
        'The page asks for a press first. An unknown or voided token answers 404.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: MailCategoryOffRequestSchema } } } },
      responses: {
        200: { description: 'The category now', content: { 'application/json': { schema: MailCategoryStateSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: the link no longer works'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await publicGuard(c);
      const { token, category, on } = c.req.valid('json');
      const { id } = await personOf(token);
      // MUT-2053: turning marketing mail back on from a mail's page is the person's own yes, not an unsubscribe.
      const state = await setCategory(store, id, category, !on, now, { source: on ? 'settings' : 'unsubscribe', surface: 'email' });
      return c.json(category === 'weeklyGuide' ? { ...state, marketingEmail: { on: await marketingEmailOf(store, id) } } : state, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/mail-preferences/marketing-off',
      tags: ['Sessions'],
      summary: 'Stop all marketing mail from a mail’s link (MUT-2053)',
      description:
        'Since 1.555.0-mut2053. The weekly guide’s opt-out page, “Stop all marketing mail”: the token from the link’s fragment, as the other pages’. Records a no to marketing email, which stops the weekly guide, product news and offers. ' +
        'Turning it back on is POST /v1/mail-preferences/category with `productNews`. An unknown or voided token answers 404.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: MarketingOffRequestSchema } } } },
      responses: {
        200: { description: 'Marketing mail now', content: { 'application/json': { schema: OfferMailSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('NOT_FOUND: the link no longer works'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = await publicGuard(c);
      return c.json(await setOffers((await personOf(c.req.valid('json').token)).id, false, now), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/mail-preferences/unsubscribe',
      tags: ['Sessions'],
      summary: 'One-click unsubscribe from a mail client (RFC 8058, ADR-279)',
      description:
        'Since 1.140.0. The List-Unsubscribe URL of the come-back offer (`mail=offers`) and the monthly summary (`mail=monthly-summary`). A ' +
        'mail client posts `List-Unsubscribe=One-Click` with no page and no origin, so there is no same-origin check. RFC 8058 puts the recipient ' +
        'in the URL, so its token is its own: signed for one person and one mail, it can only turn that mail off (never the mail-off page’s ' +
        'token). The client address’s budget applies.',
      security: [],
      request: { query: UnsubscribeQuerySchema },
      responses: {
        200: { description: 'Unsubscribed', content: { 'application/json': { schema: UnsubscribedSchema } } },
        404: errorResponse('NOT_FOUND: the link no longer works'),
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many attempts from this address'),
      },
    }),
    async (c) => {
      const now = c.get('now')();
      const ip = await options.ipLimiter.check(`mail-off:${requestClientIp((name) => c.req.header(name), settings)}`, now);
      if (!ip.allowed) {
        c.header('Retry-After', String(ip.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
      }
      const { mail, token } = c.req.valid('query');
      const userId = verifyUnsubscribeToken(settings.pepper, mail, token);
      const person = userId ? await store.users.getById(userId) : null;
      if (!person || person.status !== 'ACTIVE') throw new ApiError('NOT_FOUND', 'This link no longer works');
      if (mail === 'offers') await setOffers(person.id, false, now);
      else if (isCategoryMail(mail)) await setCategory(store, person.id, CATEGORY_OF[mail], true, now, { source: 'unsubscribe', surface: 'email' });
      else await setSwitch(store, person.id, false, now);
      // MUT-2051: the one-click POST has no page, so no portal event; the contract's `mail_one_click_unsubscribed` counts it.
      options.serverEvents?.emit('mail_one_click_unsubscribed', { mail: mail.replace('-', '_') });
      return c.json({ unsubscribed: true as const }, 200);
    },
  );

  return app;
}
