import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { isRefusedInviteDomain } from './accountants.js';
import { generateSetupToken, setupLinkOrigin } from '../auth/account-setup.js';
import { gateBusinessWrite } from '../auth/billing-gate.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp, sessionDigest } from '../auth/sessions.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import { domainOf } from '../email/domains/screen.js';
import type { Mailer } from '../email/ports.js';
import { ApiError } from '../errors.js';
import { featureOnFor } from '../features.js';
import { identityIdempotent } from '../idempotency.js';
import type { Logger } from '../logger.js';
import { ownedProfilesOf, ownsProfile } from '../personal-profile.js';
import type { RateLimiter } from '../rate-limit.js';
import { reconcileSender, targetAccessOf } from '../receipt-email/access.js';
import { ensureAccountEmailSender, landingOrganizationOf, senderProfileOf } from '../receipt-email/account-sender.js';
import { gmailConfirmationViews, type GmailConfirmationBox } from '../receipt-email/gmail-confirmations.js';
import {
  displaySenderEmail,
  isOwnAddress,
  RECEIPTS_ADDRESS,
  SENDER_VERIFY_TTL_MS,
  SENDERS_PER_ACCOUNT_MAX,
  senderEmailKey,
  senderVerifyUrl,
  senderViewOf,
} from '../receipt-email/senders.js';
import type { InboundEmailOutcome, InboundEmailRecord, LedgerStore, Organization, ReceiptEmailSenderRecord, UserRecord } from '../repositories/ports.js';
import {
  AddReceiptEmailSenderRequestSchema,
  ErrorEnvelopeSchema,
  PatchReceiptEmailSenderRequestSchema,
  ReceiptEmailArrivalsQuerySchema,
  ReceiptEmailArrivalsSchema,
  ReceiptEmailGmailConfirmationParamSchema,
  ReceiptEmailEnabledRequestSchema,
  ReceiptEmailEnabledSchema,
  ReceiptEmailIntroSeenSchema,
  ReceiptEmailQuerySchema,
  ReceiptEmailSchema,
  ReceiptEmailSenderParamSchema,
  ReceiptEmailSenderSchema,
  VerifyReceiptEmailSenderRequestSchema,
  VerifyReceiptEmailSenderResponseSchema,
} from '../schemas.js';
import { capOf } from '../usage/caps.js';
import type { UsagePlan } from '../usage/kinds.js';
import { resetsOn, usageMonthOf } from '../usage/month.js';
import { ownLineMeterOf, payerPlanOf } from '../usage/plan-of.js';
import { subjectKeyOf } from '../usage/subject.js';
import { PERSON } from './security.js';
import { businessName } from '../business-brand/names.js';

/**
 * MUT-1072 (epic MUT-1067): who may forward receipts to receipts@mtb3a.cloud, and where each address's forwards file.
 *
 *   GET    /v1/receipt-email                          the address, your senders, this month's count and cap (?profileId: one profile's)
 *   POST   /v1/receipt-email/senders                  add an address (Idempotency-Key); mails it a verification link
 *   POST   /v1/receipt-email/senders/{id}/resend      a fresh link for a pending or expired address
 *   PATCH  /v1/receipt-email/senders/{id}             point it at another profile
 *   DELETE /v1/receipt-email/senders/{id}             remove it (never the account email)
 *   POST   /v1/receipt-email/verify                   public: the link's token (from its #fragment), confirms in one tap
 *   GET    /v1/receipt-email/arrivals                 MUT-1073: Recent emails, what each forward added
 *   DELETE /v1/receipt-email/gmail-confirmations/{id} MUT-1088: dismiss Gmail's forwarding confirmation after the tap
 *   PUT    /v1/receipt-email/enabled                  MUT-1141: turn receipts by email off or on for the account
 *
 * EMAIL_RECEIPTS off: every route answers 404 (the dark-launch table). On: a person needs the operator's
 * `email_receipts` feature (stage 2) unless EMAIL_RECEIPTS_ALL_PAID (stage 3), else 404. Adding needs a paid plan on
 * the target profile's payer (403 PLAN_REQUIRED); Starter sees `available: false` and See plans.
 *
 * Person-level routes on the person's own session (PERSON: never Malafat, an API key or an agent). An accountant adds
 * senders only to a client's profile they hold an ACTIVE grant on (access.ts, plan AC12): the one write a grant allows.
 * Logs never carry an address (plan D9): `receipt_email_sender_added {verified}` only.
 */
export const RECEIPT_EMAIL_ENDPOINTS: ReadonlySet<string> = new Set([
  'GET /v1/receipt-email',
  'POST /v1/receipt-email/senders',
  'POST /v1/receipt-email/senders/:senderId/resend',
  'PATCH /v1/receipt-email/senders/:senderId',
  'DELETE /v1/receipt-email/senders/:senderId',
  'POST /v1/receipt-email/verify',
  // MUT-1073: Recent emails.
  'GET /v1/receipt-email/arrivals',
  // MUT-1088: Gmail's forwarding confirmation.
  'DELETE /v1/receipt-email/gmail-confirmations/:confirmationId',
  // MUT-1077: the first-run card dismissed.
  'POST /v1/receipt-email/intro-seen',
  // MUT-1143: the original email behind a receipt.
  'GET /v1/receipts/:receiptId/original-email',
  // MUT-1141: the account's switch.
  'PUT /v1/receipt-email/enabled',
]);
export const RECEIPT_EMAIL_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/receipt-email',
  'POST /v1/receipt-email/senders',
  'POST /v1/receipt-email/senders/:senderId/resend',
  'PATCH /v1/receipt-email/senders/:senderId',
  'DELETE /v1/receipt-email/senders/:senderId',
  'GET /v1/receipt-email/arrivals',
  'DELETE /v1/receipt-email/gmail-confirmations/:confirmationId',
  'POST /v1/receipt-email/intro-seen',
  'PUT /v1/receipt-email/enabled',
]);

/** The plans that receive emailed receipts (Basel, 2026-12-02): Starter, legacy Freelancer and no plan don't. Malafat does (Basel, 2026-12-06), capped as Firm (MUT-1722, usage/caps.ts limitsPlanOf). */
export const EMAIL_RECEIPT_PLANS: ReadonlySet<UsagePlan> = new Set<UsagePlan>(['solo', 'business', 'firm', 'malafat']);

export interface EmailReceiptsConfig {
  /** EMAIL_RECEIPTS: the deploy flag. */
  on: boolean;
  /** EMAIL_RECEIPTS_ALL_PAID: every account, without the `email_receipts` grant (stage 3). */
  allPaid: boolean;
}

export const EMAIL_RECEIPTS_OFF: EmailReceiptsConfig = { on: false, allPaid: false };

/** MUT-1073: Recent emails shows at most this many (outcomes.ts ARRIVALS_LIMIT, kept here so the route imports no pipeline). */
const ARRIVALS_LIMIT = 20;

const ARRIVAL_OUTCOME: Record<InboundEmailOutcome, 'to_review' | 'duplicate' | 'held' | 'hold_ended' | 'no_receipt' | 'not_a_purchase' | 'processing'> = {
  RECEIVED: 'processing',
  FILED: 'to_review',
  DUPLICATE: 'duplicate',
  OVER_CAP: 'held',
  EXPIRED: 'hold_ended',
  NO_RECEIPT: 'no_receipt',
  NOT_A_PURCHASE: 'not_a_purchase',
  // Never listed as an arrival (listForUser leaves them out): MUT-1088 shows them in GET /v1/receipt-email `gmailConfirmations`.
  GMAIL_CONFIRMATION: 'no_receipt',
};

/** "Filed" is never shown: in the app it means approved (plan amendment); a filed email reads "To review". */
export function arrivalView(row: InboundEmailRecord, receiptIds: string[], releasesOn: string) {
  const outcome = ARRIVAL_OUTCOME[row.outcome];
  return {
    id: row.id,
    receivedAt: row.receivedAt.toISOString(),
    subject: row.subject,
    outcome,
    mode: row.mode === 'AUTO' ? ('auto' as const) : ('manual' as const),
    profileId: row.organizationId,
    receiptIds,
    ignored: row.ignoredCount,
    releasesOn: outcome === 'held' ? releasesOn : null,
  };
}

export interface ReceiptEmailRouteOptions {
  store: LedgerStore;
  /** The base store: the public verify runs beneath the guard. */
  baseStore: LedgerStore;
  settings: SessionSettings;
  config: EmailReceiptsConfig;
  /** ACCOUNTANT_ACCESS: without it no grant counts, so no accountant path. */
  accountantAccess: boolean;
  /** MUT-2856 (MALAFAT_MONEY_RIGHTS): as the intake's. */
  moneyRights?: boolean;
  mailer: Mailer;
  logger: Logger;
  /** AC11: adds per account per hour (SENDER_ADD_POLICY). */
  addLimiter: RateLimiter;
  /** AC11: verification mails per address per day (SENDER_VERIFY_MAIL_POLICY). */
  verifyMailLimiter: RateLimiter;
  /** The public verify's budget per client address (the sign-in limiter, under its own key). */
  ipLimiter: RateLimiter;
  /** MUT-1088: opens the sealed Gmail confirmation links for GET. */
  gmailConfirmations: GmailConfirmationBox;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const jsonBody = <T>(schema: T) => ({ required: true, content: { 'application/json': { schema } } });

export function receiptEmailRoutes(options: ReceiptEmailRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, settings, config, mailer, logger } = options;
  const accessOptions = { accountantAccess: options.accountantAccess, moneyRights: options.moneyRights ?? false };
  const app = new OpenAPIHono<AppEnv>();

  /** The person's door: the operator's grant (stage 2) or every account (stage 3); else the same 404 as the flag off. */
  async function requireDoor(user: UserRecord): Promise<void> {
    if (!(await featureOnFor(store, user.id, 'email_receipts', config.allPaid))) throw new ApiError('NOT_FOUND', 'Not found');
  }

  async function planFacts(organization: Organization, now: Date): Promise<{ plan: UsagePlan; used: number; cap: number }> {
    // MUT-2630: a business with its own line has its own meter and limits.
    const own = await ownLineMeterOf(store, organization, now);
    const [plan, limits, counters] = await Promise.all([own ? own.plan : payerPlanOf(store, organization, now), own ? own.limits! : limitsOf(store, now), store.usage.countersFor(own?.subjectKey ?? subjectKeyOf(organization), [usageMonthOf(now)])]);
    const used = counters.find((c) => c.meter === 'EMAIL_RECEIPTS')?.count ?? 0;
    return { plan, used, cap: EMAIL_RECEIPT_PLANS.has(plan) ? (capOf(plan, 'EMAIL_RECEIPTS', limits) ?? 0) : 0 };
  }

  /**
   * AC10: the account email is an implicit VERIFIED sender, made on the first read once the address is verified, pointing
   * to `profile` (the profile the person opened it from, else their personal one). Skipped when another account already
   * receives from that address.
   */
  async function ensureAccountEmail(user: UserRecord, own: readonly ReceiptEmailSenderRecord[], profile: Organization | null, now: Date): Promise<void> {
    if ((await ensureAccountEmailSender(store, user, own, profile, now)) === 'created') logger.info({ event: 'receipt_email_sender_added', verified: true }, 'receipt_email_sender_added');
  }

  /** A sender of the caller's, or 404 (another account's, or none). */
  async function ownSender(user: UserRecord, senderId: string): Promise<ReceiptEmailSenderRecord> {
    const sender = await store.receiptEmailSenders.getById(senderId);
    if (!sender || sender.userId !== user.id) throw new ApiError('NOT_FOUND', 'Address not found');
    return sender;
  }

  /** The target profile, if the caller may point a sender at it (write, or an accountant's grant); 404 otherwise, as if it didn't exist. */
  async function writableTarget(c: Context<AppEnv>, user: UserRecord, profileId: string): Promise<{ organization: Organization; asAccountant: boolean }> {
    const { access, organization } = await targetAccessOf(store, user.id, profileId, accessOptions);
    if (!organization || access === 'none') throw new ApiError('NOT_FOUND', 'Profile not found');
    if (access === 'read_only') throw new ApiError('READ_ONLY_PROFILE', 'You can only read this profile', { reason: 'RECEIPTS_READ_ONLY' });
    await gateBusinessWrite(c, baseStore, organization.id);
    return { organization, asAccountant: access === 'accountant' };
  }

  async function requirePaidPlan(organization: Organization, now: Date): Promise<void> {
    const { plan } = await planFacts(organization, now);
    if (!EMAIL_RECEIPT_PLANS.has(plan)) throw new ApiError('PLAN_REQUIRED', 'Receipts by email is on paid plans', { plan });
  }

  /** Never throws and never changes the answer: a failed send leaves the sender pending, and Resend sends again. */
  async function sendVerification(c: Context<AppEnv>, sender: ReceiptEmailSenderRecord, token: string, owner: UserRecord, organization: Organization, budgetTaken = false): Promise<'sent' | 'limited' | 'not_sent'> {
    if (!budgetTaken && !(await options.verifyMailLimiter.check(`receipt-sender-verify:${sender.emailKey}`, c.get('now')())).allowed) return 'limited';
    try {
      const result = await mailer.send({
        to: sender.email,
        template: 'receipt-sender-verify',
        locale: sender.locale,
        vars: {
          ownerName: owner.displayName,
          email: sender.email,
          profileName: await businessName(store, organization, sender.locale),
          link: senderVerifyUrl(setupLinkOrigin(settings.portalOrigin, c.req.url), token),
          hours: Math.round(SENDER_VERIFY_TTL_MS / 3_600_000),
        },
        idempotencyKey: `receipt-sender-verify:${sender.id}:${sender.tokenDigest ?? ''}`,
      });
      if (result.status !== 'sent') logger.info({ template: 'receipt-sender-verify', outcome: result.status }, 'receipt sender verification not sent');
      return result.status === 'sent' ? 'sent' : 'not_sent';
    } catch (err) {
      logger.error({ err, template: 'receipt-sender-verify' }, 'receipt sender verification failed');
      return 'not_sent';
    }
  }

  async function senderView(sender: ReceiptEmailSenderRecord, callerId: string, now: Date) {
    const mine = sender.userId === callerId;
    const owner = mine ? null : await store.users.getById(sender.userId);
    const profileId = sender.isAccountEmail ? ((await senderProfileOf(store, sender, accessOptions))?.id ?? sender.organizationId) : sender.organizationId;
    return {
      id: sender.id,
      email: sender.email,
      profileId,
      status: senderViewOf(sender, now),
      pausedReason: sender.status === 'DISABLED' ? (sender.disabledReason === 'READ_ONLY' ? ('read_only' as const) : ('no_access' as const)) : null,
      verifiedAt: sender.verifiedAt?.toISOString() ?? null,
      isAccountEmail: sender.isAccountEmail,
      mine,
      addedBy: mine ? null : { name: owner?.displayName ?? '' },
    };
  }

  function addLimited(c: Context<AppEnv>, retryAfterSeconds: number): never {
    c.header('Retry-After', String(retryAfterSeconds));
    throw new ApiError('RATE_LIMITED', 'Too many addresses added; try again later', { retryAfterSeconds });
  }

  // ---- GET ----------------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receipt-email',
      tags: ['Receipts'],
      summary: 'Receipts by email: the address, your addresses and this month’s count (MUT-1072)',
      description:
        'Your account email is listed as soon as it is verified (made on this read, pointing to `profileId` if you can write there, else your personal profile). ' +
        'Losing write access to a profile pauses the addresses pointing there (`paused`), and getting it back after read-only resumes them, on this read; someone given access again after losing it chooses the profile again (PATCH, or add the address again). ' +
        'Without `profileId`: your addresses, plus the ones your accountant added for your profiles (`mine: false`). With a client’s `profileId` (an active accountant grant): only your addresses for it, and its payer’s month. ' +
        '`month` and `available` are the shown profile’s payer’s. `gmailConfirmations` (since 1.265.0-mut1088): Gmail asking to confirm forwarding from one of your verified addresses shown here. 404 where receipts by email is off for you. Additive since 1.260.0-mut1072.',
      security: PERSON,
      request: { query: ReceiptEmailQuerySchema },
      responses: {
        200: { description: 'Receipts by email', content: { 'application/json': { schema: ReceiptEmailSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
        404: errorResponse('Receipts by email is off for you, or `profileId` is not a profile you can reach'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireDoor(user);
      const now = c.get('now')();
      const { profileId } = c.req.valid('query');
      let shown: Organization | null = null;
      let asAccountant = false;
      if (profileId) {
        const { access, organization } = await targetAccessOf(store, user.id, profileId, accessOptions);
        if (!organization || access === 'none') throw new ApiError('NOT_FOUND', 'Profile not found');
        shown = organization;
        asAccountant = access === 'accountant';
      }
      const landing = await landingOrganizationOf(store, user);
      const before = await store.receiptEmailSenders.listForUser(user.id);
      await ensureAccountEmail(user, before, shown && !asAccountant ? shown : landing, now);
      const own = await Promise.all((await store.receiptEmailSenders.listForUser(user.id)).map((s) => reconcileSender(store, s, now, accessOptions)));
      const accountEmail = own.find((s) => s.isAccountEmail);
      const monthProfile = shown ?? (accountEmail ? await senderProfileOf(store, accountEmail, accessOptions) : null) ?? landing;
      let senders: ReceiptEmailSenderRecord[];
      if (shown && asAccountant) {
        senders = own.filter((s) => s.organizationId === shown.id);
      } else {
        const owned = (await ownedProfilesOf(store, user.id)).map((p) => p.id);
        const others = await store.receiptEmailSenders.listOthersForOrganizations(user.id, owned);
        senders = [...own, ...others].filter((s) => !shown || s.organizationId === shown.id);
      }
      const facts = monthProfile ? await planFacts(monthProfile, now) : { plan: 'none' as UsagePlan, used: 0, cap: 0 };
      return c.json(
        {
          address: RECEIPTS_ADDRESS,
          senders: await Promise.all(senders.map((s) => senderView(s, user.id, now))),
          maxSenders: SENDERS_PER_ACCOUNT_MAX,
          available: EMAIL_RECEIPT_PLANS.has(facts.plan),
          month: { used: facts.used, cap: facts.cap, resetsOn: resetsOn(usageMonthOf(now)) },
          // MUT-1073: the person's newest forwarded email.
          introSeen: (await store.receiptEmailSenders.introSeenOf(user.id)) !== null,
          enabled: await store.receiptEmailSenders.enabledOf(user.id),
          lastReceivedAt: (await store.inboundEmails.listForUser(user.id, 1))[0]?.receivedAt.toISOString() ?? null,
          // MUT-1088: only for the caller's own verified addresses among those shown.
          gmailConfirmations: gmailConfirmationViews(
            await store.inboundEmails.listGmailConfirmations(user.id, now),
            senders.filter((s) => s.userId === user.id),
            options.gmailConfirmations,
          ),
        },
        200,
      );
    },
  );

  // ---- First-run card (MUT-1077) ------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipt-email/intro-seen',
      tags: ['Receipts'],
      summary: 'Receipts by email: the first-run card was dismissed (MUT-1077)',
      description: 'Records, once per person, that the card was dismissed; every device then shows the one-line strip instead (`introSeen` on GET /v1/receipt-email). Idempotent: later calls change nothing. 404 where receipts by email is off for you. Additive since 1.267.0-mut1077.',
      security: PERSON,
      responses: {
        200: { description: 'Dismissed', content: { 'application/json': { schema: ReceiptEmailIntroSeenSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
        404: errorResponse('Receipts by email is off for you'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireDoor(user);
      await store.receiptEmailSenders.markIntroSeen(user.id, c.get('now')());
      return c.json({ introSeen: true as const }, 200);
    },
  );

  // ---- The account's switch (MUT-1141) ------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/receipt-email/enabled',
      tags: ['Receipts'],
      summary: 'Receipts by email: turn it off or on for your account (MUT-1141)',
      description:
        'Off: mail to receipts@mtb3a.cloud from your addresses is refused and nothing is stored or filed; your addresses stay, and mail already held waits (it expires after 31 days as usual) and files again once you turn it on. ' +
        'On is the default. Idempotent: the answer is the state after the call. Needs no paid plan, so a lapsed account can always switch it off. 404 where receipts by email is off for you. Additive since 1.268.0-mut1141.',
      security: PERSON,
      request: { body: jsonBody(ReceiptEmailEnabledRequestSchema) },
      responses: {
        200: { description: 'The switch now', content: { 'application/json': { schema: ReceiptEmailEnabledSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
        404: errorResponse('Receipts by email is off for you'),
        422: errorResponse('VALIDATION_ERROR'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireDoor(user);
      const enabled = await store.receiptEmailSenders.setEnabled(user.id, c.req.valid('json').enabled, c.get('now')());
      logger.info({ event: 'receipt_email_switched', enabled }, 'receipt_email_switched');
      return c.json({ enabled }, 200);
    },
  );

  // ---- Recent emails (MUT-1073) -------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receipt-email/arrivals',
      tags: ['Receipts'],
      summary: 'Receipts by email: the emails you forwarded lately (MUT-1073)',
      description:
        'Your last forwarded emails (at most 20), newest first, from your verified addresses: what each added. Mail from an address that isn\'t verified is never kept, so it never shows here. ' +
        'Rows with nothing added are kept 30 days; a held email until it files or its hold ends (31 days). 404 where receipts by email is off for you. Additive since 1.262.0-mut1073.',
      security: PERSON,
      request: { query: ReceiptEmailArrivalsQuerySchema },
      responses: {
        200: { description: 'Recent emails', content: { 'application/json': { schema: ReceiptEmailArrivalsSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
        404: errorResponse('Receipts by email is off for you'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireDoor(user);
      const now = c.get('now')();
      const rows = await store.inboundEmails.listForUser(user.id, c.req.valid('query').limit ?? ARRIVALS_LIMIT);
      const receiptIds = await store.inboundEmails.receiptIdsOf(rows.map((r) => r.id));
      const releasesOn = resetsOn(usageMonthOf(now));
      return c.json({ arrivals: rows.map((r) => arrivalView(r, receiptIds.get(r.id) ?? [], releasesOn)) }, 200);
    },
  );

  // ---- Add ----------------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipt-email/senders',
      tags: ['Receipts'],
      summary: 'Add an address that may forward receipts (MUT-1072)',
      description:
        `Mails the address a link that works for 72 hours; nothing it forwards files until it is confirmed. The profile must be one you can add receipts to, or a client’s you hold an active accountant grant on (its receipts land in the owner’s To review). ` +
        `One address belongs to one account: 409 SENDER_TAKEN when another account receives from it (Gmail addresses match without dots or +tags). ` +
        `422 SENDER_ADDRESS_REFUSED for a disposable, relay or MTB3A address; 422 SENDER_LIMIT past ${SENDERS_PER_ACCOUNT_MAX} addresses. ` +
        `Adding an address you already have answers it as it is (200). At most 5 adds an hour (429). 403 PLAN_REQUIRED unless the profile’s payer is on Solo, Business or Firm. Additive since 1.260.0-mut1072.`,
      security: PERSON,
      middleware: [identityIdempotent(store, 'receipt_email.sender_add')] as const,
      request: { body: jsonBody(AddReceiptEmailSenderRequestSchema) },
      responses: {
        200: { description: 'Already yours, as it is; one that was paused now files into `profileId` (since 1.696.0-mut2781)', content: { 'application/json': { schema: ReceiptEmailSenderSchema } } },
        201: { description: 'Added, waiting for confirmation', content: { 'application/json': { schema: ReceiptEmailSenderSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('PLAN_REQUIRED, READ_ONLY_PROFILE or PRINCIPAL_NOT_ACCEPTED'),
        404: errorResponse('Receipts by email is off for you, or no such profile for you'),
        409: errorResponse('SENDER_TAKEN: the address sends receipts to another account'),
        422: errorResponse('VALIDATION_FAILED, SENDER_ADDRESS_REFUSED or SENDER_LIMIT'),
        429: errorResponse('RATE_LIMITED: too many adds this hour'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireDoor(user);
      const now = c.get('now')();
      const body = c.req.valid('json');
      const budget = await options.addLimiter.check(`receipt-sender-add:${user.id}`, now);
      if (!budget.allowed) addLimited(c, budget.retryAfterSeconds);
      const { organization } = await writableTarget(c, user, body.profileId);
      await requirePaidPlan(organization, now);
      const email = displaySenderEmail(body.email);
      if (isOwnAddress(email) || isRefusedInviteDomain(domainOf(email))) throw new ApiError('SENDER_ADDRESS_REFUSED', 'Use an address you read yourself, not a throwaway or forwarding one');
      const emailKey = senderEmailKey(email);
      const verified = emailKey === senderEmailKey(user.email) && user.emailVerifiedAt !== null;
      // Typed in again, an address of theirs that is paused is the person choosing this profile for it, as the PATCH is.
      // One of theirs that is live already is answered as it is, below.
      const mine = (await store.receiptEmailSenders.listForUser(user.id)).filter((s) => s.emailKey === emailKey);
      const paused = mine.every((s) => s.status === 'DISABLED') ? mine.find((s) => s.verifiedAt !== null) : undefined;
      if (paused) {
        const back = await store.receiptEmailSenders.setProfile({ id: paused.id, organizationId: organization.id, at: now });
        if (back === 'taken') throw new ApiError('SENDER_TAKEN', 'This address already sends receipts to another account');
        if (back) return c.json(await senderView(back, user.id, now), 200);
      }
      const token = verified ? null : generateSetupToken();
      const result = await store.receiptEmailSenders.add({
        userId: user.id,
        organizationId: organization.id,
        email,
        emailKey,
        locale: body.locale ?? user.locale,
        // The account email, typed in again, is verified already (it is the sign-in address).
        verified,
        tokenDigest: token ? sessionDigest(settings.pepper, token) : null,
        tokenExpiresAt: token ? new Date(now.getTime() + SENDER_VERIFY_TTL_MS) : null,
        isAccountEmail: verified,
        at: now,
        max: SENDERS_PER_ACCOUNT_MAX,
      });
      if (result.kind === 'taken') throw new ApiError('SENDER_TAKEN', 'This address already sends receipts to another account');
      if (result.kind === 'limit') throw new ApiError('SENDER_LIMIT', `You can have up to ${SENDERS_PER_ACCOUNT_MAX} addresses`, { max: SENDERS_PER_ACCOUNT_MAX });
      if (result.kind === 'exists') return c.json(await senderView(result.sender, user.id, now), 200);
      logger.info({ event: 'receipt_email_sender_added', verified }, 'receipt_email_sender_added');
      if (token) await sendVerification(c, result.sender, token, user, organization);
      return c.json(await senderView(result.sender, user.id, now), 201);
    },
  );

  // ---- Resend -------------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipt-email/senders/{senderId}/resend',
      tags: ['Receipts'],
      summary: 'Mail a fresh confirmation link (MUT-1072)',
      description:
        'For an address waiting for confirmation or whose link expired: a new link for 72 hours (the old one stops working). At most 3 mails a day per address (429). 409 CONFLICT when it is confirmed or paused. Additive since 1.260.0-mut1072.',
      security: PERSON,
      request: { params: ReceiptEmailSenderParamSchema },
      responses: {
        200: { description: 'Sent', content: { 'application/json': { schema: ReceiptEmailSenderSchema } } },
        401: errorResponse('Not signed in'),
        404: errorResponse('No such address of yours, or receipts by email is off for you'),
        409: errorResponse('CONFLICT: details.reason NOT_PENDING'),
        429: errorResponse('RATE_LIMITED: three links a day per address'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireDoor(user);
      const now = c.get('now')();
      const sender = await ownSender(user, c.req.valid('param').senderId);
      if (sender.status !== 'PENDING') throw new ApiError('CONFLICT', 'This address isn’t waiting for confirmation', { reason: 'NOT_PENDING' });
      const { organization } = await writableTarget(c, user, sender.organizationId);
      // The budget is checked before the token changes, so a refused resend leaves the old link working.
      const budget = await options.verifyMailLimiter.check(`receipt-sender-verify:${sender.emailKey}`, now);
      if (!budget.allowed) {
        c.header('Retry-After', String(budget.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Try again shortly', { retryAfterSeconds: budget.retryAfterSeconds });
      }
      const token = generateSetupToken();
      const reissued = await store.receiptEmailSenders.reissue({ id: sender.id, tokenDigest: sessionDigest(settings.pepper, token), tokenExpiresAt: new Date(now.getTime() + SENDER_VERIFY_TTL_MS), at: now });
      if (!reissued) throw new ApiError('CONFLICT', 'This address isn’t waiting for confirmation', { reason: 'NOT_PENDING' });
      await sendVerification(c, reissued, token, user, organization, true);
      return c.json(await senderView(reissued, user.id, now), 200);
    },
  );

  // ---- Re-point -----------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/receipt-email/senders/{senderId}',
      tags: ['Receipts'],
      summary: 'Point an address at another profile (MUT-1072)',
      description:
        'Any of your addresses, the account email included. A paused address points at a profile you can write to and resumes (409 SENDER_TAKEN if another account confirmed it meanwhile). Idempotent. Additive since 1.260.0-mut1072.',
      security: PERSON,
      request: { params: ReceiptEmailSenderParamSchema, body: jsonBody(PatchReceiptEmailSenderRequestSchema) },
      responses: {
        200: { description: 'The address now', content: { 'application/json': { schema: ReceiptEmailSenderSchema } } },
        401: errorResponse('Not signed in'),
        403: errorResponse('PLAN_REQUIRED or READ_ONLY_PROFILE'),
        404: errorResponse('No such address of yours or profile for you, or receipts by email is off for you'),
        409: errorResponse('SENDER_TAKEN'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireDoor(user);
      const now = c.get('now')();
      const sender = await ownSender(user, c.req.valid('param').senderId);
      const { organization } = await writableTarget(c, user, c.req.valid('json').profileId);
      await requirePaidPlan(organization, now);
      const updated = await store.receiptEmailSenders.setProfile({ id: sender.id, organizationId: organization.id, at: now });
      if (updated === 'taken') throw new ApiError('SENDER_TAKEN', 'This address already sends receipts to another account');
      if (!updated) throw new ApiError('NOT_FOUND', 'Address not found');
      return c.json(await senderView(updated, user.id, now), 200);
    },
  );

  // ---- Remove -------------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/receipt-email/senders/{senderId}',
      tags: ['Receipts'],
      summary: 'Remove an address (MUT-1072)',
      description:
        'Your own address, or one your accountant added for a profile you own. Nothing it forwards files after this; receipts it filed stay. The account email can’t be removed (409 CONFLICT, details.reason ACCOUNT_EMAIL): point it elsewhere instead. Additive since 1.260.0-mut1072.',
      security: PERSON,
      request: { params: ReceiptEmailSenderParamSchema },
      responses: {
        204: { description: 'Removed' },
        401: errorResponse('Not signed in'),
        404: errorResponse('No such address for you, or receipts by email is off for you'),
        409: errorResponse('CONFLICT: details.reason ACCOUNT_EMAIL'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireDoor(user);
      const sender = await store.receiptEmailSenders.getById(c.req.valid('param').senderId);
      if (!sender) throw new ApiError('NOT_FOUND', 'Address not found');
      if (sender.userId !== user.id) {
        // The owner of the profile it files into may remove someone else's (their accountant's) address.
        const organization = await store.organizations.getById(sender.organizationId);
        const membership = organization ? await store.memberships.find(user.id, organization.id) : null;
        if (!organization || !membership || !ownsProfile(organization, user.id, membership.role)) throw new ApiError('NOT_FOUND', 'Address not found');
      }
      if (sender.isAccountEmail) throw new ApiError('CONFLICT', 'Your account email can’t be removed; point it at another profile', { reason: 'ACCOUNT_EMAIL' });
      await store.receiptEmailSenders.remove(sender.id);
      return c.body(null, 204);
    },
  );

  // ---- Gmail's forwarding confirmation (MUT-1088) -------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/receipt-email/gmail-confirmations/{confirmationId}',
      tags: ['Receipts'],
      summary: 'Dismiss Gmail’s forwarding confirmation (MUT-1088)',
      description:
        'After the person opens the link (or types the code in Gmail): it leaves `gmailConfirmations` on every device. We can’t see whether Google confirmed it; the first automatic forward does. ' +
        'Only your own; 404 for another account’s, one already dismissed or expired, or where receipts by email is off for you. Additive since 1.265.0-mut1088.',
      security: PERSON,
      request: { params: ReceiptEmailGmailConfirmationParamSchema },
      responses: {
        204: { description: 'Dismissed' },
        401: errorResponse('Not signed in'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED'),
        404: errorResponse('No such confirmation for you, or receipts by email is off for you'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      await requireDoor(user);
      if (!(await store.inboundEmails.dismissGmailConfirmation(user.id, c.req.valid('param').confirmationId))) throw new ApiError('NOT_FOUND', 'Not found');
      return c.body(null, 204);
    },
  );

  // ---- Verify (public) ----------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receipt-email/verify',
      tags: ['Receipts'],
      summary: 'Confirm an address from its link (public) (MUT-1072)',
      description:
        'The token from the link’s #fragment, in the body (MUT-559 D3), from the portal’s /verify-sender page, signed in or out. One tap: `confirmed`; again: `already`; past 72 hours: `expired`; another account confirmed the address first: `in_use`. ' +
        'An unknown, replaced or removed link answers 404. Same-origin only; a per-address budget (429). Additive since 1.260.0-mut1072.',
      security: [],
      request: { body: jsonBody(VerifyReceiptEmailSenderRequestSchema) },
      responses: {
        200: { description: 'What the link did', content: { 'application/json': { schema: VerifyReceiptEmailSenderResponseSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: errorResponse('No such link, or receipts by email is off'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      // The phone app opening the link (no fetch metadata, no cookie) passes like the portal does (accountants.ts publicGuard).
      const native = !c.req.header('sec-fetch-site') && !c.req.header('origin') && !c.req.header('cookie');
      if (!native && !isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Open the link from the MTB3A portal itself');
      const now = c.get('now')();
      const ip = await options.ipLimiter.check(`receipt-sender-verify:${requestClientIp((name) => c.req.header(name), settings)}`, now);
      if (!ip.allowed) {
        c.header('Retry-After', String(ip.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
      }
      const result = await baseStore.receiptEmailSenders.verify({ tokenDigest: sessionDigest(settings.pepper, c.req.valid('json').token), at: now });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'This link is no longer active');
      const profileName = (await baseStore.organizations.getById(result.sender.organizationId))?.name ?? null;
      const state: 'confirmed' | 'already' | 'expired' | 'in_use' = result.kind === 'verified' ? 'confirmed' : result.kind === 'taken' ? 'in_use' : result.kind;
      if (result.kind === 'verified') logger.info({ event: 'receipt_email_sender_verified' }, 'receipt_email_sender_verified');
      return c.json({ state, email: result.sender.email, profileName }, 200);
    },
  );

  return app;
}
