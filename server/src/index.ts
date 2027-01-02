// MUT-1950: first, so the local flag layers are in process.env before anything reads it (dev and local QA only).
import { MemoryDocumentTypeLibrary } from './business-papers/type-library.js';
import { createMakhzanClient } from './makhzan/client.js';
import { createPaperCopies } from './makhzan/paper-copies.js';
import { MAKHZAN_WEBHOOK_POLICY } from './routes/makhzan-webhook.js';
import { flagStartupLine } from './env/bootstrap.js';
import { momentsSettingsFrom } from './moments/settings.js';
import { trialPilotEndsAtOf } from './billing/accountant-trial.js';
import { RouteMeter } from './usage/route-meter.js';
import { IdNumberVault } from './payroll/id-number.js';
import { HoursSealer } from './payroll/hours/figures.js';
import { profileIdVault } from './pii/sealed-id.js';
import { TwoFactorKeys, TWO_FACTOR_POLICY } from './auth/two-factor.js';
import { assertPacksFor, HttpTaxAuthorityClient, RegistryLookup, TokenBox } from './jurisdictions/index.js';
import { AGENT_PERSON_REQUESTS_PER_MINUTE, AGENT_REQUESTS_PER_MINUTE, createApp } from './app.js';
import { CORE_LIVE } from './issuing/jurisdictions.js';
import { documentSignerFrom, signerStatus } from './issuing/pdf/sign/index.js';
import { loadConfig, readOidcAudience, registrationNumberWarning, twoFactorSealKeys } from './config.js';
import { FcmPushSender, parseServiceAccount } from './push/fcm-sender.js';
import { createPushService, DISABLED_PUSH } from './push/service.js';
import { HttpOcrClient } from './receipts/ocr-client.js';
import { CloudTasksDispatcher } from './receipts/reading/cloud-tasks.js';
import { InlineDispatcher } from './receipts/reading/dispatcher.js';
import { createRenderSandbox } from './receipts/thumbnails/sandbox.js';
import { claudeMessagesClientFrom, receiptAiModelFrom } from './receipts/ai/provider.js';
import { ClaudeStatementAiModel, FakeStatementAiModel, type StatementAiModel } from './bank-statements/ai-model.js';
import { posthogStatementAiEvents } from './bank-statements/ai-step.js';
import { ClaudeSupportDraftModel } from './support/ai/draft.js';
import { STATEMENT_READ_JOB_PATH } from './routes/bank-statements.js';
import { INCOME_INVOICE_READ_JOB_PATH } from './routes/income-invoices.js';
import { BOOKS_CHECK_JOB_PATH } from './books-check/batch.js';
import { INBOUND_JOB_PATH, InlineInboundDispatcher, type InboundDispatcher } from './routes/receipt-email-inbound.js';
import { googleIdTokenHeaders } from './receipts/reading/id-token.js';
import { googleOidcVerifier } from './receipts/reading/oidc.js';
import { startServer } from './listen.js';
import { createLogger } from './logger.js';
import type { SmsTransport } from './sms/ports.js';
import { HttpSmsTransport } from './sms/transports/http.js';
import { LogSmsTransport } from './sms/transports/log.js';
import { MemorySmsTransport } from './sms/transports/memory.js';
import { shutdownAndFlush } from './observability/reporter.js';
import { apiRelease, createSentryReporter, serverPackageVersion } from './observability/sentry-node.js';
import { parseTelemetryFlag, POSTHOG_ENABLED_FLAG, SENTRY_ENABLED_FLAG, serverPostHogEnabled, serverSentryEnabled } from './observability/telemetry-gate.js';
import { posthogReceiptAiEvents } from './receipts/ai/posthog-events.js';
import { posthogAiLimitEvents } from './receipts/ai/limit-reached.js';
import { posthogCardTrialMailEvents, posthogTrialEvents } from './billing/trial-events.js';
import { posthogForm101Events } from './payroll/form101/events.js';
import { loggedServerEvents, posthogServerEvents } from './analytics/server-events.js';
import { Form101Sealer } from './payroll/form101/seal.js';
import { trustAnchorsFrom } from './payroll/form101/signer.js';
import { limiterFor, useSharedRateLimits } from './rate-limit.js';
import { createSharedRateLimits } from './rate-limit-shared.js';
import { createUpstashWindowStore } from './rate-limit-upstash.js';
import { reportPosted } from './general-ledger/events.js';
import { prismaPosting } from './repositories/prisma-gl-posting.js';
import { PrismaLedgerStore } from './repositories/prisma.js';
import { GcsAttachmentStorage } from './attachments/storage.js';
import { runSweep } from './attachments/scan/scan-sweep.js';
import { CloudRunScanner, FakeScanner } from './attachments/scan/scanner-client.js';
import { LocalAttachmentStorage, requestOrigin } from './attachments/local-storage.js';
import { allowedHostsOf } from './http/host-guard.js';
import { SIGN_IN_POLICY, SignInThrottle, sessionDigest } from './auth/sessions.js';
import { createSharedSignInLockout, type SignInLockout } from './auth/sign-in-lockout.js';
import { createUpstashLockoutStore } from './auth/sign-in-lockout-upstash.js';
import { createArgon2Hasher } from './auth/users.js';
import { CachedFxRates, FrankfurterSource } from './fx-rates.js';
import { PUBLIC_FX_POLICY } from './routes/fx-rates.js';
import { createStripeGateway, RECONCILE_BUDGET, WEBHOOK_BUDGET } from './billing/stripe/gateway.js';
import { startBillingEngine } from './billing/engine/start.js';
import { billingTaxes } from './billing/jurisdictions/index.js';
import { CHECKOUT_BUDGET, createCheckoutGateway } from './billing/stripe/checkout-gateway.js';
import { createPlanGateway } from './billing/stripe/plan-gateway.js';
import { offersFor } from './billing/offer.js';
import { createAccountStripeGateway } from './billing/stripe/account-gateway.js';
import { STRIPE_WEBHOOK_POLICY } from './routes/stripe-billing.js';
import { BILLING_SESSION_POLICY } from './routes/billing.js';
import { EMAIL_WEBHOOK_POLICY } from './routes/email-webhook.js';
import { defaultOAuthLimiters } from './routes/oauth.js';
import { createMailHealth } from './email/mail-health.js';
import { createMailer } from './email/mailer.js';
import { MAIL_MEASUREMENT_RETENTION_MS } from './email/mail-measurement.js';
import type { MailTransport } from './email/ports.js';
import { createResendTransport } from './email/transports/resend.js';
import { createLogTransport } from './email/transports/log.js';
import { MemoryMailTransport } from './email/transports/memory.js';
import { NOOP_TRANSPORT } from './email/transports/noop.js';
import { SELF_SERVICE_POLICY } from './auth/self-service.js';
import { createTurnstileVerifier, UNCONFIGURED_TURNSTILE } from './auth/turnstile.js';
import { SIGN_IN_CODE_POLICY } from './auth/sign-in-code.js';
import { defaultSelfServiceOptions, deviceSignupLimiters } from './routes/self-service.js';
import { CachedDomainChecker, createDomainScreen } from './email/domains/screen.js';
import { createDnsDomainChecker, DOMAIN_CHECK_BUDGET_MS } from './email/domains/dns-checker.js';
import { createFixtureDomainChecker } from './email/domains/fixture-checker.js';
import { createRdapClient } from './email/domains/rdap.js';
import { createReviewDigest, REVIEW_PAGE_PATH, scheduleReviewDigest } from './email/review-digest.js';
import { webauthnConfigOf } from './auth/webauthn.js';
import { pruneSecurity } from './security/attack-alerts.js';
import { createEmailCodeClient } from './identity/email-code-client.js';
import { createPasskeyServiceClient } from './identity/passkey-client.js';
import { TeamClient } from './identity/team-client.js';
import { createTeamAccessGate } from './identity/team-access.js';
import { createTeamRoster } from './identity/team-roster.js';
import { createTeamConfirm } from './identity/team-confirm.js';
import { createTeamReconciler } from './identity/team-reconciler.js';
import { createTeamOrgsReader, createTeamProfilesView } from './identity/team-profiles.js';
import { Redis } from '@upstash/redis';
import { createLayeredMembershipStore, createLocalMembershipStore, createTeamMembershipChecker, createUpstashMembershipStore } from './identity/team-membership.js';
import { prismaTeamSnapshotLoader } from './identity/team-snapshot-db.js';
import { createAddOwnedTeamBusinesses } from './identity/team-businesses.js';
import { createCarryTeamDetails } from './identity/team-details.js';
import { logoPrints } from './issuing/pdf/render.js';
import { createTeamRegister, TEAM_REGISTER_BUDGET_MS } from './identity/team-register.js';
import { barmajiyatDoorOf } from './auth/barmajiyat-door.js';
import { createTeamOwnerMove } from './identity/team-owner-move.js';
import { createIdentityVerifier } from './identity/token.js';
import { measuredFetch } from './reviewers.js';

const config = loadConfig();
assertPacksFor(config.INVOICING_JURISDICTIONS);
// MUT-2740 (ADR-809): the one place the setting is read; checkout, re-taxing, the billing engine and the API ask this.
const ourTaxes = billingTaxes(config.BILLING_TAX_JURISDICTIONS);
const logger = createLogger(config.LOG_LEVEL);
if (flagStartupLine) logger.info(flagStartupLine);
// MUT-148 (ADR-091): first, so a crash while wiring the rest is reported too.
// ADR-236: only a production API reports (never the dev server or the local API release-QA drives), unless SENTRY_ENABLED says otherwise.
const sentryEnabled = serverSentryEnabled({ runtimeEnv: config.NODE_ENV, flag: parseTelemetryFlag(SENTRY_ENABLED_FLAG, config.SENTRY_ENABLED), dsn: config.SENTRY_DSN });
const reporter = createSentryReporter({
  dsn: sentryEnabled ? config.SENTRY_DSN : undefined,
  environment: config.SENTRY_ENVIRONMENT,
  release: apiRelease(serverPackageVersion(), config.SERVICE_VERSION),
});
const posthogKey = config.POSTHOG_PROJECT_KEY;
const posthogEnabled = serverPostHogEnabled({ runtimeEnv: config.NODE_ENV, flag: parseTelemetryFlag(POSTHOG_ENABLED_FLAG, config.POSTHOG_ENABLED), key: posthogKey });
const serverEvents = posthogEnabled && posthogKey ? posthogServerEvents({ fetchImpl: measuredFetch, key: posthogKey, environment: config.SENTRY_ENVIRONMENT ?? config.NODE_ENV, warn: (message) => logger.warn({}, message) }) : loggedServerEvents(logger);
// MUT-731 (ADR-284): STARTER_PLAN is the store's, so every entitlement reader (routes and jobs) resolves the same way.
// MUT-1102 (ADR-388): PILOT_END likewise, so the pilot grace resolves the same in every reader.
// MUT-1282 (epic MUT-1277): with GENERAL_LEDGER on, every money write posts to the profile's books; off, the store is as before.
const store = PrismaLedgerStore.connect(config.DATABASE_URL, { billingDetailsDue: config.BILLING_DETAILS_DUE, starterPlan: config.STARTER_PLAN, pilotEnd: config.PILOT_END, malafatPays: config.MALAFAT_PAYS, paidBusinessCaps: config.PAID_BUSINESS_CAPS, paidHardCaps: config.PAID_HARD_CAPS, billingEngine: config.BILLING_ENGINE, onPlanLimitsError: (error) => logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'plan limits could not be read; serving the last good rows or the code values'), ...(config.GENERAL_LEDGER ? { posting: prismaPosting, postWrites: { onPosted: (_organizationId, result) => reportPosted(result, serverEvents, logger) } } : {}) });
// MUT-872 (ADR-550): every budget below is counted in Upstash when it is configured (always, on production and staging),
// so the limits hold across Cloud Run instances; it is installed before the first limiter is built.
/** BAR-46: this server's client of the Team service; null while no Team switch has given it an address and a key. */
const teamClient = config.TEAM_SERVICE_URL && config.TEAM_SERVICE_SECRET ? new TeamClient({ baseUrl: config.TEAM_SERVICE_URL, app: 'mtb3a', secret: config.TEAM_SERVICE_SECRET }) : null;
/** The countries this server issues in. */
const invoicingJurisdictions = [...config.INVOICING_JURISDICTIONS, ...(config.CORE_INVOICING ? [CORE_LIVE] : [])];
// BAR-69, BAR-131: one cached list of a person's businesses for both that read it.
const teamVisitClient = config.TEAM_SERVICE_URL && config.TEAM_SERVICE_SECRET ? new TeamClient({ baseUrl: config.TEAM_SERVICE_URL, app: 'mtb3a', secret: config.TEAM_SERVICE_SECRET, timeoutMs: 2_000 }) : null;
const teamOrgsOf = teamVisitClient ? createTeamOrgsReader({ client: teamVisitClient, logger }) : null;
/** BAR-66/BAR-69: one membership cache for the list and the access path, in Upstash when configured (shared by every instance), this process as the fallback. */
function teamCheckerOf() {
  if (!config.TEAM_SERVICE_URL || !config.TEAM_SERVICE_SECRET) return null;
  const shared = config.UPSTASH_REDIS_REST_URL && config.UPSTASH_REDIS_REST_TOKEN
    ? createUpstashMembershipStore(new Redis({ url: config.UPSTASH_REDIS_REST_URL, token: config.UPSTASH_REDIS_REST_TOKEN, retry: false, enableTelemetry: false }))
    : null;
  const cache = createLayeredMembershipStore({ shared, local: createLocalMembershipStore(), onSharedError: (error) => logger.warn({ error: error instanceof Error ? error.message : String(error) }, 'team membership cache unreachable; this instance only') });
  // A request waits on this one, so it gives up sooner than a job does.
  const client = new TeamClient({ baseUrl: config.TEAM_SERVICE_URL, app: 'mtb3a', secret: config.TEAM_SERVICE_SECRET, timeoutMs: 2_000 });
  return createTeamMembershipChecker({ client, store: cache, pepper: config.SESSION_TOKEN_PEPPER, logger });
}
const teamChecker = teamCheckerOf();

const sharedRateLimits = config.UPSTASH_REDIS_REST_URL && config.UPSTASH_REDIS_REST_TOKEN
  ? createSharedRateLimits({ store: createUpstashWindowStore({ url: config.UPSTASH_REDIS_REST_URL, token: config.UPSTASH_REDIS_REST_TOKEN }), pepper: config.SESSION_TOKEN_PEPPER, logger })
  : null;
useSharedRateLimits(sharedRateLimits);
const rateLimiter = limiterFor('rate', config.RATE_LIMIT_PER_MINUTE);
// MUT-1898 (ADR-751): wrong passwords are counted in Upstash with the rate limits, so the lockout holds across instances.
const signInThrottle: SignInLockout = config.UPSTASH_REDIS_REST_URL && config.UPSTASH_REDIS_REST_TOKEN
  ? createSharedSignInLockout({ store: createUpstashLockoutStore({ url: config.UPSTASH_REDIS_REST_URL, token: config.UPSTASH_REDIS_REST_TOKEN }), pepper: config.SESSION_TOKEN_PEPPER, logger })
  : new SignInThrottle();
const signInIpLimiter = limiterFor('signInIp', SIGN_IN_POLICY.ipPerMinute);
// MUT-287: the anonymous GET /v1/public/fx-rates keys one window per address; built here so the timer below prunes it.
const publicFxIpLimiter = limiterFor('publicFxIp', PUBLIC_FX_POLICY.ipPerMinute);
const stripeWebhookIpLimiter = limiterFor('stripeWebhookIp', STRIPE_WEBHOOK_POLICY.ipPerMinute);
// MUT-360 D7: one gateway per budget; config refuses a key without its webhook secret, so both or neither exist.
const stripeGateway = (budget: { timeoutMs: number; maxNetworkRetries: number }) =>
  createStripeGateway({ secretKey: config.STRIPE_SECRET_KEY!, webhookSecret: config.STRIPE_WEBHOOK_SECRET!, ...budget, now: () => new Date() });
// MUT-362 (eng review D2): the same restricted key, widened with Write on Customers, Checkout Sessions and Customer portal.
const stripe = config.STRIPE_SECRET_KEY
  ? {
      webhookGateway: stripeGateway(WEBHOOK_BUDGET),
      reconcileGateway: stripeGateway(RECONCILE_BUDGET),
      // MUT-525 (R6): a QA run's own coupon is read uncached, so creating or deleting it shows at once.
      checkoutGateway: createCheckoutGateway({ secretKey: config.STRIPE_SECRET_KEY, ...CHECKOUT_BUDGET, now: () => new Date(), ...(config.BILLING_OFFER_COUPON_ID || config.BILLING_STAY_COUPON_ID || config.BILLING_PILOT_COUPON_ID ? { couponTtlMs: 0 } : {}) }),
      // MUT-333 (D14): the same key, which also needs Write on Subscriptions to end them when an account closes.
      accountGateway: createAccountStripeGateway({ secretKey: config.STRIPE_SECRET_KEY, ...CHECKOUT_BUDGET }),
      // MUT-531: the same key's Write on Subscriptions (MUT-333 D14) also changes a person's own plan.
      planGateway: createPlanGateway({ secretKey: config.STRIPE_SECRET_KEY, ...CHECKOUT_BUDGET, now: () => new Date() }),
    }
  : null;
const billingSessionLimiter = limiterFor('billingSession', BILLING_SESSION_POLICY.perMinute);
const makhzanWebhookIpLimiter = limiterFor('makhzanWebhookIp', MAKHZAN_WEBHOOK_POLICY.ipPerMinute);
const emailWebhookIpLimiter = limiterFor('emailWebhookIp', EMAIL_WEBHOOK_POLICY.ipPerMinute);
// MUT-434: built here (not inside createApp) so the timer below can prune them; a client_id key is attacker-chosen.
const oauthLimiters = defaultOAuthLimiters();
const agentLimiter = limiterFor('agent', AGENT_REQUESTS_PER_MINUTE);
// MUT-435 (review D4): a person's agents together.
const agentPersonLimiter = limiterFor('agentPerson', AGENT_PERSON_REQUESTS_PER_MINUTE);

// MUT-359 (ADR-159 §5): config has already refused every half-configured mailer, and log/memory in production.
const memoryOutbox = config.MAILER === 'memory' ? new MemoryMailTransport() : null;
const mailTransport: MailTransport =
  config.MAILER === 'resend' ? createResendTransport({ apiKey: config.RESEND_API_KEY! })
  : config.MAILER === 'log' ? createLogTransport(logger)
  : memoryOutbox ?? NOOP_TRANSPORT;
// MUT-1436: config has already refused a half-configured provider.
const smsTransport: SmsTransport =
  config.SMS_PROVIDER === 'http' ? new HttpSmsTransport({ url: config.SMS_PROVIDER_URL!, apiKey: config.SMS_PROVIDER_API_KEY! })
  : config.SMS_PROVIDER === 'memory' ? new MemorySmsTransport()
  : new LogSmsTransport(logger);
const mailer = createMailer({
  transport: mailTransport,
  store,
  logger,
  now: () => new Date(),
  fromAddress: config.MAIL_FROM_ADDRESS ?? 'no-reply@example.invalid',
  replyTo: config.MAIL_REPLY_TO ?? null,
  ...(config.MAIL_SENDER_NAME_AR ? { senderNameAr: config.MAIL_SENDER_NAME_AR } : {}),
  limits: { daily: config.MAIL_DAILY_CAP, securityReserve: config.MAIL_SECURITY_RESERVE, perRecipient: config.MAIL_RECIPIENT_DAILY_CAP },
  // MUT-468: the mail art is served by the portal; the Privacy link goes to the website.
  ...(config.PORTAL_ORIGIN ? { artOrigin: config.PORTAL_ORIGIN } : {}),
  ...(config.WEBSITE_ORIGIN ? { websiteOrigin: config.WEBSITE_ORIGIN } : {}),
});
/** MUT-359 (D2): the send log keeps 30 days; pruned hourly. */
const MAIL_LOG_RETENTION_MS = 30 * 24 * 3_600_000;
const MAIL_PRUNE_EVERY_MS = 3_600_000;

// MUT-366 (ADR-159): signup and recovery. Config has refused a production server that could mail a link without a
// real Turnstile secret; with none here (production, mail off) the check fails closed and recovery mails nothing anyway.
const selfService = {
  ...defaultSelfServiceOptions(),
  // Built here (not taken from the defaults) so the timer below can prune them.
  ipLimiter: limiterFor('selfServiceIp', SELF_SERVICE_POLICY.ipPerHour, 3_600_000),
  addressMinuteLimiter: limiterFor('addressMinute', SELF_SERVICE_POLICY.addressPerMinute),
  addressDayLimiter: limiterFor('addressDay', SELF_SERVICE_POLICY.addressPerDay, 24 * 3_600_000),
  signupEnabled: config.SELF_SIGNUP_ENABLED,
  barmajiyatOnly: config.SIGNUP_BARMAJIYAT_ONLY,
  // MUT-731: the doors tell the landing whether the free Starter plan is on.
  starterPlan: config.STARTER_PLAN,
  // MUT-737 (ADR-289): every verified sign-up opens at once; the review and its digest are retired.
  openSignup: config.OPEN_SIGNUP,
  // MUT-2318 (ADR-724): the email-first sign-in and the sign-up screen with its two boxes.
  emailFirstSignIn: config.EMAIL_FIRST_SIGN_IN,
  // MUT-1072: the doors say receipts by email is open to every paid account (stage 3).
  emailReceipts: config.EMAIL_RECEIPTS && config.EMAIL_RECEIPTS_ALL_PAID,
  // MUT-1064: the website's Books check block shows only while the books check is on and published (BOOKS_CHECK_PUBLIC).
  booksCheck: config.BOOKS_CHECK && config.BOOKS_CHECK_PUBLIC,
  // MUT-1044 (ADR-378): the phone's Create an account; its per-day limiters are built here so the timer below prunes them.
  deviceSignup: config.DEVICE_SIGNUP,
  // MUT-1045 (ADR-378 §9): the create ask's Turnstile check; config refuses it without DEVICE_SIGNUP and a secret.
  deviceSignupCaptcha: config.DEVICE_SIGNUP_CAPTCHA,
  ...deviceSignupLimiters(),
  // MUT-368 (D1): GET /v1/self-service offers a door only where a link can really be mailed.
  mailsLinks: config.MAILER !== 'noop' && Boolean(config.TURNSTILE_SECRET),
  // MUT-889: the sign-in page stops offering recovery while the mailer is capped or the provider refuses our account.
  mailHealth: createMailHealth({ store, logger, now: () => new Date(), dailyCap: config.MAIL_DAILY_CAP }),
  turnstile: config.TURNSTILE_SECRET ? createTurnstileVerifier({ secret: config.TURNSTILE_SECRET, logger }) : UNCONFIGURED_TURNSTILE,
  floors: { signupMs: config.SIGNUP_RESPONSE_FLOOR_MS, recoveryMs: config.RECOVERY_RESPONSE_FLOOR_MS, screenMs: DOMAIN_CHECK_BUDGET_MS },
  // MUT-367 (ADR-159 §7a): DNS and RDAP in production (config refuses the fixture there), cached per domain.
  domainScreen: createDomainScreen({
    checker: new CachedDomainChecker(
      config.EMAIL_DOMAIN_CHECKER === 'dns' ? createDnsDomainChecker({ rdap: createRdapClient({ fetch, now: () => new Date() }) }) : createFixtureDomainChecker(() => new Date()),
      { now: () => new Date() },
    ),
    now: () => new Date(),
    logger,
  }),
};
// MUT-367 (D13, D27): the operator digest, nudged by each pending signup and swept a few minutes past each UTC hour.
// MUT-460: it links to the portal's signups page when the server knows the portal's origin.
const reviewDigest = createReviewDigest({
  store,
  mailer,
  logger,
  now: () => new Date(),
  to: config.OPERATOR_ALERT_EMAIL ?? null,
  reviewLink: config.PORTAL_ORIGIN ? `${config.PORTAL_ORIGIN.replace(/\/+$/, '')}${REVIEW_PAGE_PATH}` : null,
});
/** D9: unredeemed SIGNUP links are deleted a week after they expire; checked hourly, like the mail log. */
const SIGNUP_LINK_RETENTION_MS = SELF_SERVICE_POLICY.pruneAfterExpiryDays * 24 * 3_600_000;

// MUT-115 (D2): config has already refused an origin outside the RP ID; null = no passkeys.
const webauthn = webauthnConfigOf({ rpId: config.WEBAUTHN_RP_ID, origins: config.WEBAUTHN_ORIGINS, portalOrigin: config.PORTAL_ORIGIN });

// MUT-642: the company/nonprofit lookup; answers are cached for a day.
const registry = new RegistryLookup({
  baseUrl: config.DATA_GOV_IL_URL,
  companiesResource: config.DATA_GOV_IL_COMPANIES_RESOURCE,
  nonprofitsResource: config.DATA_GOV_IL_NONPROFITS_RESOURCE,
  timeoutMs: config.DATA_GOV_IL_TIMEOUT_MS,
  ttlMs: 24 * 60 * 60 * 1000,
});

// MUT-571/572: the Tax Authority's Open API, only where configured (TAX_AUTHORITY_ENV). The token key is the configured
// one, or (outside production and staging, which config refuses without it) one derived from the session pepper.
const taxAuthority = config.TAX_AUTHORITY_ENV
  ? {
      client: new HttpTaxAuthorityClient({
        environment: config.TAX_AUTHORITY_ENV,
        baseUrl: config.TAX_AUTHORITY_BASE_URL ?? 'https://openapi.taxes.gov.il/shaam/tsandbox',
        // MUT-1321: the guide's sandbox host for the file services; production has no default (config refuses it unset).
        filesBaseUrl: config.TAX_AUTHORITY_FILES_BASE_URL ?? 'https://ita-api.taxes.gov.il/shaam/tsandbox',
        clientId: config.TAX_AUTHORITY_CLIENT_ID!,
        clientSecret: config.TAX_AUTHORITY_CLIENT_SECRET!,
        redirectUri: config.TAX_AUTHORITY_REDIRECT_URI!,
        scope: config.TAX_AUTHORITY_SCOPE,
        timeoutMs: config.TAX_AUTHORITY_TIMEOUT_MS,
      }),
      box: new TokenBox(config.TAX_AUTHORITY_TOKEN_KEY ?? `pepper:${config.SESSION_TOKEN_PEPPER}`),
      // MUT-710 (D12): token issue, refresh and disconnects into the 12-month authentication log.
      authLog: logger,
      stateSecret: sessionDigest(config.SESSION_TOKEN_PEPPER, 'mut-571-tax-authority-state-v1'),
      // The spec's test registration number until MUT-567 gives the real one.
      accountingSoftwareNumber: config.TAX_AUTHORITY_SOFTWARE_NUMBER ?? 987654321,
    }
  : null;

const fxRates = new CachedFxRates({
  source: new FrankfurterSource({ url: config.FX_RATES_URL, timeoutMs: config.FX_RATES_TIMEOUT_MS, logger }),
  ttlMs: config.FX_RATES_TTL_MINUTES * 60_000,
  logger,
});

// MUT-396: local-disk storage for the dev server and local QA (config refuses it in production and staging). Its URL
// secret is derived from the session pepper: no new secret, and stable across `tsx watch` restarts.
const localAttachments =
  config.ATTACHMENTS_DRIVER === 'local'
    ? new LocalAttachmentStorage({
        dir: config.ATTACHMENTS_DIR,
        secret: sessionDigest(config.SESSION_TOKEN_PEPPER, 'mut-396-local-attachments-v1'),
        origin: requestOrigin,
      })
    : null;

// MUT-441: the server's receipt reader. Config has refused SERVER_OCR without OCR_URL, and a deployed one without
// READ_QUEUE (and READ_QUEUE without API_ORIGIN and READ_INVOKER_SA). A local http sidecar takes no ID token.
const readAudience = readOidcAudience(config);
/** MUT-1073: one task per stored email (`<id>-0`), so a retried enqueue for the same mail is dropped by Cloud Tasks. */
const cloudTasksInbound = (tasks: CloudTasksDispatcher): InboundDispatcher => ({ enqueue: (inboundId) => tasks.enqueue(inboundId, 0) });
const receiptReading =
  config.SERVER_OCR && config.OCR_URL
    ? {
        ocr: new HttpOcrClient({ baseUrl: config.OCR_URL, ...(config.OCR_URL.startsWith('https://') ? { authHeaders: googleIdTokenHeaders(config.OCR_URL) } : {}) }),
        dispatcher:
          config.READ_QUEUE && config.API_ORIGIN && config.READ_INVOKER_SA && readAudience
            ? new CloudTasksDispatcher({ queue: config.READ_QUEUE, apiOrigin: config.API_ORIGIN, invokerServiceAccount: config.READ_INVOKER_SA, audience: readAudience })
            : new InlineDispatcher({ delayMs: config.QA_READ_DELAY_MS }),
      }
    : null;
// MUT-1332: receipt thumbnails, phase `thumb` of the read job, on the same queue; their own dispatcher, so they run
// with SERVER_OCR off too. Made only from CLEAN files (ATTACHMENT_SCAN on).
const receiptThumbnails = config.RECEIPT_THUMBNAILS
  ? {
      dispatcher:
        config.READ_QUEUE && config.API_ORIGIN && config.READ_INVOKER_SA && readAudience
          ? new CloudTasksDispatcher({ queue: config.READ_QUEUE, apiOrigin: config.API_ORIGIN, invokerServiceAccount: config.READ_INVOKER_SA, audience: readAudience })
          : new InlineDispatcher({ delayMs: config.QA_READ_DELAY_MS }),
      render: createRenderSandbox(),
    }
  : null;
// MUT-791: statements read on the same OCR service and queue, on their own job route.
const bankStatements =
  config.BANK_STATEMENTS && receiptReading
    ? {
        dispatcher:
          config.READ_QUEUE && config.API_ORIGIN && config.READ_INVOKER_SA && readAudience
            ? new CloudTasksDispatcher({ queue: config.READ_QUEUE, apiOrigin: config.API_ORIGIN, invokerServiceAccount: config.READ_INVOKER_SA, audience: readAudience, jobPath: STATEMENT_READ_JOB_PATH, idField: 'readId' })
            : new InlineDispatcher({ delayMs: config.QA_READ_DELAY_MS }),
      }
    : null;
// MUT-507: the invoice inbox, read on the same OCR service and queue, on its own job route.
const invoiceInbox =
  config.INVOICE_INBOX && receiptReading
    ? {
        dispatcher:
          config.READ_QUEUE && config.API_ORIGIN && config.READ_INVOKER_SA && readAudience
            ? new CloudTasksDispatcher({ queue: config.READ_QUEUE, apiOrigin: config.API_ORIGIN, invokerServiceAccount: config.READ_INVOKER_SA, audience: readAudience, jobPath: INCOME_INVOICE_READ_JOB_PATH, idField: 'invoiceId' })
            : new InlineDispatcher({ delayMs: config.QA_READ_DELAY_MS }),
        forAll: config.INVOICE_INBOX_FOR_ALL,
      }
    : null;
// MUT-1009 / MUT-1319 (ADR-464): Claude on Anthropic's own API (the default) or on Vertex AI, or QA's fake.
const receiptAiModel = receiptAiModelFrom(config);
// MUT-1361 (ADR-536): the statement AI step on the receipts' primary model and client; QA's fake under RECEIPT_AI_FAKE.
const statementAiModel: StatementAiModel | null =
  config.STATEMENT_AI && config.RECEIPT_AI ? (config.RECEIPT_AI_FAKE ? new FakeStatementAiModel() : new ClaudeStatementAiModel(claudeMessagesClientFrom(config), config.RECEIPT_AI_MODEL)) : null;
const readInvokers = [config.READ_INVOKER_SA, config.SWEEP_INVOKER_SA].filter((email): email is string => Boolean(email));
const receiptReadVerifier = readAudience && readInvokers.length > 0 ? googleOidcVerifier({ audience: readAudience, allowedEmails: readInvokers }) : null;

// MUT-855: a copy that leaves without long-term data (B-T) says so in the log (signature_ltv_degraded).
const documentSigner = documentSignerFrom(config, { log: { warn: (details, message) => logger.warn(details, message) } });
// MUT-735 (ADR-281): the route statistics, flushed from live requests (cpu_idle stops timers) and on shutdown.
const routeMeter = new RouteMeter({ sink: (deltas) => store.usage.addRouteUsage(deltas), now: () => new Date(), logError: (err) => logger.error({ err }, 'route usage flush failed; batch dropped') });
// MUT-780 (ADR-350): FCM push when FCM_PROJECT_ID is set (the runtime's identity sends; the JSON key is a local fallback);
// otherwise dark. A malformed service-account JSON stops the boot here, naming the variable and no part of it.
const pushService = config.FCM_PROJECT_ID
  ? createPushService({ store, sender: new FcmPushSender({ projectId: config.FCM_PROJECT_ID, account: config.FCM_SERVICE_ACCOUNT_JSON ? parseServiceAccount(config.FCM_SERVICE_ACCOUNT_JSON) : undefined }), logger })
  : DISABLED_PUSH;
// MUT-1018 (ADR-236): `receipt_ai_read` reaches PostHog only from a production API (POSTHOG_ENABLED overrides); otherwise a log line.
const app = createApp({
  store,
  logger,
  ...(statementAiModel
    ? { statementAi: { model: statementAiModel, ...(posthogEnabled && posthogKey ? { events: posthogStatementAiEvents({ fetchImpl: measuredFetch, key: posthogKey, environment: config.SENTRY_ENVIRONMENT ?? config.NODE_ENV, warn: (message) => logger.warn({}, message) }) } : {}) } }
    : {}),
  ...(posthogEnabled && posthogKey ? { receiptAiEvents: posthogReceiptAiEvents({ fetchImpl: measuredFetch, key: posthogKey, environment: config.SENTRY_ENVIRONMENT ?? config.NODE_ENV, warn: (message) => logger.warn({}, message) }) } : {}),
  ...(posthogEnabled && posthogKey ? { aiLimitEvents: posthogAiLimitEvents({ fetchImpl: measuredFetch, key: posthogKey, environment: config.SENTRY_ENVIRONMENT ?? config.NODE_ENV, warn: (message) => logger.warn({}, message) }) } : {}),
  ...(posthogEnabled && posthogKey ? { trialEvents: posthogTrialEvents({ fetchImpl: measuredFetch, key: posthogKey, environment: config.SENTRY_ENVIRONMENT ?? config.NODE_ENV, warn: (message) => logger.warn({}, message) }) } : {}),
  // MUT-1356: card_trial_mail_sent, behind the same telemetry gate.
  // MUT-1902: the employee's Form 101 events, behind the same gate.
  serverEvents,
  ...(posthogEnabled && posthogKey ? { form101Events: posthogForm101Events({ fetchImpl: measuredFetch, key: posthogKey, environment: config.SENTRY_ENVIRONMENT ?? config.NODE_ENV, warn: (message) => logger.warn({}, message) }) } : {}),
  ...(posthogEnabled && posthogKey ? { cardTrialMailEvents: posthogCardTrialMailEvents({ fetchImpl: measuredFetch, key: posthogKey, environment: config.SENTRY_ENVIRONMENT ?? config.NODE_ENV, warn: (message) => logger.warn({}, message) }) } : {}),
  rateLimiter,
  routeMeter,
  // MUT-710 (ADR-274 D4): its own key on production and staging (config refuses to start without it); elsewhere
  // derived from the session pepper, as the Tax Authority's box is.
  twoFactorKeys: new TwoFactorKeys(twoFactorSealKeys(config)),
  // MUT-641 (ADR-265): null in production until ISSUING_SIGNER=kms is configured; while null, the PDF routes answer 503
  // SIGNING_NOT_CONFIGURED. A kms signer whose chain is wrong stops the boot here (documentSignerFrom).
  documentSigner,
  documentLookV2: config.DOCUMENT_LOOK_V2,
  // MUT-2298 (epic MUT-2105): dark unless PAGE_LAYOUT (and DOCUMENT_LOOK_V2).
  pageLayout: config.PAGE_LAYOUT,
  adminToken: config.MUTABA3A_ADMIN_TOKEN,
  keyEnvironment: config.API_KEY_ENVIRONMENT,
  version: config.SERVICE_VERSION,
  attachments: localAttachments ?? (config.ATTACHMENTS_BUCKET ? new GcsAttachmentStorage(config.ATTACHMENTS_BUCKET, undefined, config.QUARANTINE_BUCKET ?? null) : null),
  // MUT-56: the ClamAV service where SCANNER_URL is set (always, on a deployed service); the fake in dev and local QA.
  attachmentScan: config.ATTACHMENT_SCAN,
  attachmentScanner: !config.ATTACHMENT_SCAN ? null : config.SCANNER_URL ? new CloudRunScanner(config.SCANNER_URL) : config.ATTACHMENTS_BUCKET || localAttachments ? new FakeScanner() : null,
  attachmentScanTimeoutMs: config.SCAN_TIMEOUT_MS,
  localAttachments,
  attachmentUrlTtlSeconds: config.ATTACHMENTS_URL_TTL_SECONDS,
  receiptsLibrary: config.RECEIPTS_LIBRARY,
  receiptReading,
  receiptThumbnails,
  receiptReadVerifier,
  // MUT-1009/1013: the receipt AI fallback, dark unless RECEIPT_AI (config refuses it without SERVER_OCR and VERTEX_PROJECT).
  receiptAi: config.RECEIPT_AI,
  receiptAiModel,
  bankStatements,
  invoiceInbox,
  invoiceCopies: config.INVOICE_COPIES,
  mcpInboxWrites: config.MCP_INBOX_WRITES,
  mcpWriteCap: config.MCP_WRITES_PER_GRANT_PER_DAY,
  mcpAllowedOrigins: config.MCP_ALLOWED_ORIGINS,
  ...(config.WEBSITE_ORIGIN ? { websiteOrigin: config.WEBSITE_ORIGIN } : {}),
  accountantAccess: config.ACCOUNTANT_ACCESS,
  ownerInvites: config.OWNER_INVITES,
  accountantProvisioning: config.ACCOUNTANT_PROVISIONING,
  // MUT-1352 (ADR-469): the accountant's trial at set-up, dark unless ACCOUNTANT_TRIALS.
  accountantTrials: config.ACCOUNTANT_TRIALS ? { pilotEndsAt: trialPilotEndsAtOf(config.ACCOUNTANT_TRIAL_PILOT_ENDS_AT), cohort: config.ACCOUNTANT_TRIAL_COHORT, givingOff: true } : null,
  push: pushService,
  vatPeriodReminders: config.VAT_PERIOD_REMINDERS,
  vatDetailedReport: config.VAT_DETAILED_REPORT,
  accountantMessages: config.ACCOUNTANT_MESSAGES,
  accountantOffice: config.ACCOUNTANT_OFFICE,
  clientFees: config.CLIENT_FEES,
  accountantWrite: config.ACCOUNTANT_WRITE,
  accountantRequests: config.ACCOUNTANT_REQUESTS,
  accountantRequestNoteToThread: config.ACCOUNTANT_REQUEST_NOTE_TO_THREAD,
  // MUT-1060: the books check, dark unless BOOKS_CHECK; historical FX from the same provider as /v1/fx-rates (MUT-1093).
  // MUT-1061: a batch's check is a task on the read queue (its own job route, the same invoker); locally, inline.
  booksCheck: config.BOOKS_CHECK
    ? {
        fx: { url: config.FX_RATES_URL, timeoutMs: config.FX_RATES_TIMEOUT_MS },
        paidWithSince: config.BOOKS_CHECK_PAID_WITH_SINCE ?? null,
        dispatcher:
          config.READ_QUEUE && config.API_ORIGIN && config.READ_INVOKER_SA && readAudience
            ? new CloudTasksDispatcher({ queue: config.READ_QUEUE, apiOrigin: config.API_ORIGIN, invokerServiceAccount: config.READ_INVOKER_SA, audience: readAudience, jobPath: BOOKS_CHECK_JOB_PATH, idField: 'runId' })
            : null,
      }
    : null,
  // MUT-992: payroll, dark unless PAYROLL; ID numbers sealed with PAYROLL_PII_KEY (dev: derived from the pepper).
  // MUT-1901: electronic Form 101 under it, dark unless FORM_101 (config refuses FORM_101 without PAYROLL).
  payroll: config.PAYROLL ? { vault: new IdNumberVault(config.PAYROLL_PII_KEY ?? `pepper:${config.SESSION_TOKEN_PEPPER}`, config.SESSION_TOKEN_PEPPER), form101: config.FORM_101, form101Sealer: new Form101Sealer(config.PAYROLL_PII_KEY ?? `pepper:${config.SESSION_TOKEN_PEPPER}`), form101Signing: { kind: config.FORM_101_SIGNER, trustAnchors: trustAnchorsFrom(config.FORM_101_TRUST_ANCHORS) } } : null,
  // MUT-2431: months of hours from an HR app, dark unless PAYROLL_HOURS; sealed with payroll's key under their own context.
  payrollHours: config.PAYROLL_HOURS ? { sealer: new HoursSealer(config.PAYROLL_PII_KEY ?? `pepper:${config.SESSION_TOKEN_PEPPER}`) } : null,
  // MUT-1902: the employee's Form 101 codes by SMS (the MUT-1436 transport, log in development), only while FORM_101 is on.
  form101Sms: config.FORM_101 ? { transport: smsTransport, senderId: config.SMS_SENDER_ID } : null,
  // MUT-1406: a business profile's tax identity, dark unless CLIENT_IDENTITY; ID numbers sealed with PROFILE_PII_KEY (dev: derived from the pepper).
  clientIdentity: config.CLIENT_IDENTITY ? { vault: profileIdVault(config.PROFILE_PII_KEY ?? `pepper:${config.SESSION_TOKEN_PEPPER}`, config.SESSION_TOKEN_PEPPER) } : null,
  // MUT-1072: receipts by email, dark unless EMAIL_RECEIPTS.
  emailReceipts: { on: config.EMAIL_RECEIPTS, allPaid: config.EMAIL_RECEIPTS_ALL_PAID },
  // MUT-1224: with MOMENTS_ENGINE the push budget (MOMENTS_PUSH_PER_*) replaces REMINDER_CAP_PER_* in period-status, so old phones plan to it.
  reminders: {
    enabled: config.REMINDERS_ENABLED,
    slot: config.REMINDER_DEFAULT_SLOT,
    caps: config.MOMENTS_ENGINE ? { perDay: config.MOMENTS_PUSH_PER_DAY, perWeek: config.MOMENTS_PUSH_PER_WEEK } : { perDay: config.REMINDER_CAP_PER_DAY, perWeek: config.REMINDER_CAP_PER_WEEK },
    dailyCheckin: config.DAILY_CHECKIN_ENABLED,
  },
  // MUT-1224 (epic MUT-1222): the moments engine (dark unless MOMENTS_ENGINE) and Basel's budget (MOMENTS_*).
  moments: momentsSettingsFrom(config, (message) => logger.warn(message)),
  productNews: { enabled: config.PRODUCT_NEWS_MAIL, hebrew: config.PRODUCT_NEWS_HEBREW },
  mailLinkTracking: config.MAIL_LINK_TRACKING,
  weeklyGuideMail: config.WEEKLY_GUIDE_MAIL,
  // MUT-1240 (ADR-470): the support desk's person-facing routes, dark unless SUPPORT_DESK_ENABLED.
  supportDesk: config.SUPPORT_DESK_ENABLED,
  // MUT-469: the welcome mail, and the store listings its badges link to.
  welcomeMail: { enabled: config.WELCOME_MAIL, stores: { ios: config.STORE_LINK_IOS ?? null, android: config.STORE_LINK_ANDROID ?? null } },
  // MUT-1511: the desk's intake caps.
  supportLimits: {
    threadsPerPersonPerHour: config.SUPPORT_THREADS_PER_PERSON_PER_HOUR,
    threadsPerPersonPerDay: config.SUPPORT_THREADS_PER_PERSON_PER_DAY,
    p1AlertsPerRequesterPerHour: config.SUPPORT_P1_ALERTS_PER_REQUESTER_PER_HOUR,
    mailPerSenderPerHour: config.SUPPORT_MAIL_PER_SENDER_PER_HOUR,
    unverifiedMailPerHour: config.SUPPORT_UNVERIFIED_MAIL_PER_HOUR,
    acksPerHour: config.SUPPORT_ACKS_PER_HOUR,
  },
  // MUT-1456 (ADR-475): projects replace expense groups for the clients, dark unless PROJECTS_V2.
  projectsV2: config.PROJECTS_V2,
  // MUT-1563 (ADR-747): the accountant's questions about a record, dark unless DOCUMENT_INQUIRIES.
  documentInquiries: config.DOCUMENT_INQUIRIES,
  // MUT-1589 (epic MUT-1584): the issued document's new page, dark unless DOCUMENT_ACTIONS.
  documentActions: config.DOCUMENT_ACTIONS,
  // MUT-1435 (epic MUT-1400): sending an issued document to a customer by email, dark unless DOCUMENT_SEND.
  documentSend: config.DOCUMENT_SEND,
  // MUT-1436: the SMS channel of that send, dark unless DOCUMENT_SMS; the provider's receipts verify under SMS_DLR_SECRET.
  documentSms: config.DOCUMENT_SMS ? { transport: smsTransport, senderId: config.SMS_SENDER_ID } : null,
  smsDlr: config.SMS_DLR_SECRET ? { secret: config.SMS_DLR_SECRET } : null,
  // MUT-1489 (epic MUT-1402): To review's routes and its feature name, dark unless REVIEW_INBOX.
  reviewInbox: config.REVIEW_INBOX,
  // MUT-1391 (epic MUT-432): what a person's Claude sends for review, dark unless AGENT_REVIEWS (and only where statements are read).
  agentReviews: config.AGENT_REVIEWS,
  // MUT-1606 (ADR-488): the business's transfer details and answer, dark unless BUSINESS_DETAILS.
  businessDetails: config.BUSINESS_DETAILS,
  // MUT-1853 (ADR-541): tax details required, dark unless TAX_DETAILS_REQUIRED.
  taxDetailsRequired: config.TAX_DETAILS_REQUIRED,
  // MUT-1988 (ADR-562): the phone's section tools, dark unless SECTION_TOOLS.
  sectionTools: config.SECTION_TOOLS,
  // MUT-2035 (ADR-567): business profiles' state words, dark unless BUSINESS_TERMS.
  businessTerms: config.BUSINESS_TERMS,
  // MUT-1322 (ADR-705, ADR-710): withholding tax controls and input, dark unless WITHHOLDING_TAX.
  withholdingTax: config.WITHHOLDING_TAX,
  // MUT-2305 (ADR-712): the S4 refusal of a receipt with no customer and no Skip, dark unless CUSTOMER_FIRST_STRICT.
  customerFirstStrict: config.CUSTOMER_FIRST_STRICT,
  // MUT-2043 (ADR-630): the phone's business Home, dark unless BUSINESS_HOME.
  businessHome: config.BUSINESS_HOME,
  // MUT-2151 (ADR-637): Issue document leads, dark unless ISSUE_FIRST.
  issueFirst: config.ISSUE_FIRST,
  // MUT-1962 (ADR-554): one business identity, dark unless ONE_BUSINESS_IDENTITY (needs CLIENT_IDENTITY).
  oneBusinessIdentity: config.ONE_BUSINESS_IDENTITY,
  // MUT-1443 (ADR-493): cheques, dark unless CHEQUES.
  cheques: config.CHEQUES,
  chequeDirectionThresholds: { issued: config.CHEQUE_DIRECTION_ISSUED, received: config.CHEQUE_DIRECTION_RECEIVED },
  // MUT-1800 (ADR-529): supplier credits, dark unless SUPPLIER_CREDITS.
  supplierCredits: config.SUPPLIER_CREDITS,
  // MUT-1164 (epic MUT-1162): the accounting-software export, dark unless ACCOUNTING_EXPORT.
  accountingExport: config.ACCOUNTING_EXPORT,
  fxHistory: { url: config.FX_RATES_URL, timeoutMs: config.FX_RATES_TIMEOUT_MS },
  // MUT-1280 (epic MUT-1277): the general ledger, dark unless GENERAL_LEDGER.
  generalLedger: config.GENERAL_LEDGER ? { accountantOpens: config.GENERAL_LEDGER_ACCOUNTANT_OPEN } : undefined,
  // MUT-1795 (ADR-635): the VAT at risk and Books check R17, dark unless VAT_AT_RISK_ENABLED.
  vatAtRisk: config.VAT_AT_RISK_ENABLED,
  // MUT-1804 (ADR-636): Books check R18–R21 and the scoped run on filing, dark unless BOOKS_RECONCILE_ENABLED.
  booksReconcile: config.BOOKS_RECONCILE_ENABLED,
  // MUT-1975 (ADR-627): quotes, dark unless QUOTES (D-B5: on once the phone build is in the stores).
  quotes: config.QUOTES,
  // MUT-2152 (ADR-637): next steps and linked documents, dark unless DOCUMENT_FLOW (on after the accountant reviews the flow map).
  documentFlow: config.DOCUMENT_FLOW,
  // MUT-2143 (ADR-639): the delivery note, dark unless DELIVERY_NOTES (on once the phone build that knows it is in the stores).
  deliveryNotes: config.DELIVERY_NOTES,
  // MUT-2175 (ADR-643): papers linked from outside MTB3A, dark unless LINKED_PAPERS.
  linkedPapers: config.LINKED_PAPERS,
  // MUT-2136 (ADR-648): the grouped category picker and the categories review in the clients, dark unless CATEGORY_SETUP.
  categorySetup: config.CATEGORY_SETUP,
  // MUT-2007 (epic MUT-2005): dark unless SAVED_ITEMS.
  savedItems: config.SAVED_ITEMS,
  budget: config.BUDGET,
  portalNav: config.PORTAL_NAV,
  // MUT-2510 (epic MUT-2509, ADR-759): the phone's new navigation, dark unless PHONE_NAV.
  phoneNav: config.PHONE_NAV,
  // MUT-2525 (ADR-767): approval notices, dark unless APPROVAL_NOTICES.
  approvalNotices: config.APPROVAL_NOTICES,
  clientAnswers: config.CLIENT_ANSWERS ? config.CLIENT_ANSWERS_OFFICES : [],
  // MUT-2006 (epic MUT-2005): dark unless CUSTOMER_REMINDERS.
  customerReminders: config.CUSTOMER_REMINDERS,
  // MUT-2012: dark unless BUSINESS_PAPERS.
  businessPapers: config.BUSINESS_PAPERS,
  // MUT-2400: the stand-in only, until MUT-2398 connects Makhzan.
  makhzan: config.MAKHZAN_URL && config.MAKHZAN_SERVICE_KEY && config.MAKHZAN_WEBHOOK_SECRET ? { client: createMakhzanClient({ baseUrl: config.MAKHZAN_URL, serviceKey: config.MAKHZAN_SERVICE_KEY, pagesUrl: config.MAKHZAN_PAGES_URL }), webhookSecret: config.MAKHZAN_WEBHOOK_SECRET, papers: createPaperCopies({ baseUrl: config.MAKHZAN_URL, serviceKey: config.MAKHZAN_SERVICE_KEY }) } : null,
  makhzanWebhookIpLimiter,
  ...(config.DOCUMENT_TYPES_STAND_IN ? { documentTypes: new MemoryDocumentTypeLibrary() } : {}),
  // MUT-2010: dark unless QUOTE_ACCEPT.
  quoteAccept: config.QUOTE_ACCEPT,
  // MUT-2008: dark unless REPEAT_DOCUMENTS.
  repeatDocuments: config.REPEAT_DOCUMENTS,
  // MUT-2009 (epic MUT-2005): importing customers and suppliers from a CSV or Excel file: the /v1/contact-imports routes and `contact_import` in /v1/me features.
  contactImport: config.CONTACT_IMPORT,
  // MUT-2211 (epic MUT-2005): exporting a list as CSV or Excel: the /v1/list-exports routes and `list_export` in /v1/me features.
  listExport: config.LIST_EXPORT,
  // MUT-2017 (ADR-673): the iQR on newly issued documents, on unless ISSUED_IQR=false.
  issuedIqr: config.ISSUED_IQR,
  // MUT-2018: the iQR reader, dark unless IQR_READER (or the profile owner's grant).
  iqrReader: config.IQR_READER,
  // MUT-2274 (epic MUT-2005): dark unless HOW_TO_PAY, or the owner's `how_to_pay` grant.
  howToPay: config.HOW_TO_PAY,
  // MUT-2257 (epic MUT-2250): the review desk, dark unless REVIEW_DESK, or the person's `review_desk` grant.
  reviewDesk: config.REVIEW_DESK,
  // MUT-2322 (epic MUT-2321): dark unless COLLECTIONS (production refuses an unapproved country, config.ts, MUT-2326).
  collections: config.COLLECTIONS,
  // MUT-2314 (epic MUT-2310, ADR-726): the phone's one current profile, dark unless ONE_PROFILE.
  oneProfile: config.ONE_PROFILE,
  // MUT-2449 (epic MUT-2445, ADR-750): the built-in Personal is You, dark unless PERSONAL_YOU.
  personalYou: config.PERSONAL_YOU,
  // MUT-2456 (epic MUT-2446, ADR-750): goals and the money set aside, dark unless SAVINGS_GOALS.
  savingsGoals: config.SAVINGS_GOALS,
  // MUT-2462 (epic MUT-2447, ADR-777): Your year, dark unless YOUR_YEAR.
  yourYear: config.YOUR_YEAR,
  // MUT-2622 (ADR-796): personal money in, dark unless MONEY_IN.
  moneyIn: config.MONEY_IN,
  // MUT-2452 (epic MUT-2445, ADR-750): Pay yourself, dark unless OWN_WITHDRAWALS.
  ownWithdrawals: config.OWN_WITHDRAWALS,
  // MUT-1662 (ADR-537): Won't be paid, on unless WRITE_OFF=false.
  writeOff: config.WRITE_OFF,
  // MUT-1481 (ADR-534): payment lines, dark unless PAYMENT_LINES.
  paymentLines: config.PAYMENT_LINES,
  // MUT-1244 (ADR-471): AI drafts for staff, dark unless SUPPORT_AI_DRAFTS_ENABLED.
  ...(config.SUPPORT_AI_DRAFTS_ENABLED ? { supportDraftModel: new ClaudeSupportDraftModel(claudeMessagesClientFrom(config), config.SUPPORT_AI_MODEL) } : {}),
  // MUT-1073: receipts@mtb3a.cloud's intake; the task rides the read queue, on its own job route.
  inboundEmail: {
    secret: config.INBOUND_HMAC_SECRET ?? null,
    dispatcher:
      config.READ_QUEUE && config.API_ORIGIN && config.READ_INVOKER_SA && readAudience
        ? cloudTasksInbound(new CloudTasksDispatcher({ queue: config.READ_QUEUE, apiOrigin: config.API_ORIGIN, invokerServiceAccount: config.READ_INVOKER_SA, audience: readAudience, jobPath: INBOUND_JOB_PATH, idField: 'inboundId' }))
        : new InlineInboundDispatcher(),
    production: config.NODE_ENV === 'production',
    autoForward: config.EMAIL_RECEIPTS_AUTO_FORWARD,
  },
  partnerProgram: { on: config.PARTNER_PROGRAM, attributeProvisioned: config.PARTNER_ATTRIBUTE_PROVISIONED, attributePilot: config.PARTNER_ATTRIBUTE_PILOT },
  malafatDelegation: config.MALAFAT_DELEGATION,
  refuseKeyMoneyWrites: config.MALAFAT_REFUSE_KEY_MONEY_WRITES,
  oauthClientLocalHttp: config.OAUTH_CLIENT_LOCAL_HTTP,
  emailCode: config.EMAIL_CODE_URL && config.EMAIL_CODE_SECRET ? createEmailCodeClient({ baseUrl: config.EMAIL_CODE_URL, app: 'mtb3a', secret: config.EMAIL_CODE_SECRET }) : null,
  // BAR-77: the passkey service (the offer's passkey count, the door's kill switch); unset = the offer is hidden for linked accounts, the door stays on.
  passkeyService: config.PASSKEY_SERVICE_URL && config.PASSKEY_SERVICE_SECRET ? createPasskeyServiceClient({ baseUrl: config.PASSKEY_SERVICE_URL, app: 'mtb3a', secret: config.PASSKEY_SERVICE_SECRET }) : null,
  // BAR-78: the MIRROR reconciler (every 5 minutes on the scheduler); off = the job answers 404.
  // MUT-2892: an accountant invited from the setup page finds the invitation when they sign in with Barmajiyat.
  teamAccountantInvites: teamVisitClient,
  // BAR-69: /v1/me's profile list follows the Team service (off = MTB3A's own list).
  teamProfiles: config.TEAM_PROFILE_LIST && teamClient && teamChecker && teamOrgsOf ? createTeamProfilesView({ identities: store.barmajiyatIdentities, client: teamClient, checker: teamChecker, logger, orgsOf: teamOrgsOf }) : null,
  // BAR-131: a business its owner started in another app gets its record when they open MTB3A.
  addOwnedTeamBusinesses: config.TEAM_PROFILE_LIST && teamVisitClient && teamOrgsOf ? createAddOwnedTeamBusinesses({ store, client: teamVisitClient, orgsOf: teamOrgsOf, now: () => new Date(), logger, carry: createCarryTeamDetails({ store, client: teamVisitClient, now: () => new Date(), live: invoicingJurisdictions, prints: logoPrints, logger }) }) : null,
  teamOrganizations: config.TEAM_PROFILE_LIST ? teamClient : null,
  // MUT-1893: a person the team removed is refused on their next request (off = MTB3A's own memberships decide alone).
  teamAccess: config.TEAM_ACCESS && teamChecker ? createTeamAccessGate({ teams: store.businessTeams, identities: store.barmajiyatIdentities, checker: teamChecker }) : null,
  // The same switch: a role is given from the team only where leaving the team takes it away.
  teamRoster: config.TEAM_ACCESS && teamVisitClient && teamChecker ? createTeamRoster({ client: teamVisitClient, teams: store.businessTeams, identities: store.barmajiyatIdentities, users: store.users, checker: teamChecker, logger }) : null,
  // BAR-85: team changes confirmed on the Barmajiyat page (off = /v1/team/* answers 404).
  teamConfirm: config.TEAM_CONFIRM && teamClient && config.IDENTITY_PROJECT_ID && config.IDENTITY_RETURN_URL
    ? createTeamConfirm({
        verifier: createIdentityVerifier({ projectId: config.IDENTITY_PROJECT_ID }),
        team: teamClient,
        uidOf: async (userId) => (await store.barmajiyatIdentities.findByUser(userId))?.uid ?? null,
        verifiedEmailOf: async (userId) => {
          const user = await store.users.getById(userId);
          return user?.emailVerifiedAt ? user.email : null;
        },
        ...(teamChecker ? { forgetMembership: teamChecker.forget } : {}),
        pageOrigin: config.IDENTITY_PAGE_ORIGIN,
        returnUrl: config.IDENTITY_RETURN_URL,
        requireStrong: config.TEAM_CONFIRM_STRONG,
        now: () => new Date(),
      })
    : null,
  teamReconciler: config.TEAM_RECONCILER_ENABLED && teamClient
    ? createTeamReconciler({ load: prismaTeamSnapshotLoader(config.DATABASE_URL, { names: config.TEAM_NAMES, brand: config.TEAM_BRAND }), client: teamClient, teams: store.businessTeams, now: () => new Date(), logo: (orgId, logoId) => store.issuing.getLogo(orgId, logoId), log: (line) => logger.warn(line, 'team logo refused') })
    : null,
  barmajiyatDoor: barmajiyatDoorOf(config),
  // A person who links becomes their Barmajiyat uid in the Team service at once, so their bill opens; the reconciler is the backup.
  moveOwnedTeams: config.TEAM_RECONCILER_ENABLED && config.TEAM_SERVICE_URL && config.TEAM_SERVICE_SECRET
    ? createTeamOwnerMove({ client: new TeamClient({ baseUrl: config.TEAM_SERVICE_URL, app: 'mtb3a', secret: config.TEAM_SERVICE_SECRET, timeoutMs: TEAM_REGISTER_BUDGET_MS }), store, now: () => new Date(), logger })
    : null,
  // MUT-2554: a business an app makes is in the Team service before the app has its answer; a slow service is given up on.
  registerBusinessTeam: config.TEAM_RECONCILER_ENABLED && config.TEAM_SERVICE_URL && config.TEAM_SERVICE_SECRET
    ? createTeamRegister({ client: new TeamClient({ baseUrl: config.TEAM_SERVICE_URL, app: 'mtb3a', secret: config.TEAM_SERVICE_SECRET, timeoutMs: TEAM_REGISTER_BUDGET_MS }), teams: store.businessTeams, now: () => new Date(), logger, names: config.TEAM_NAMES })
    : null,
  billingEngine: store.billingEngine
    ? startBillingEngine({
        store,
        taxes: ourTaxes,
        engineStore: store.billingEngine,
        // config refuses BILLING_ENGINE without each of these.
        paymentsOpen: config.PAYMENTS_OPEN,
        stripeKey: config.STRIPE_SECRET_KEY!, token: config.BILLING_ENGINE_TOKEN!, ...(config.BILLING_ENGINE_OPERATOR_TOKEN ? { operatorToken: config.BILLING_ENGINE_OPERATOR_TOKEN } : {}),
        serviceUrl: config.BILLING_SERVICE_URL!, eventsSecret: config.BILLING_EVENTS_SECRET!, verifier: createIdentityVerifier({ projectId: config.IDENTITY_PROJECT_ID! }), logger, reporter,
      })
    : null,
  identityVerifier: config.IDENTITY_PROJECT_ID ? createIdentityVerifier({ projectId: config.IDENTITY_PROJECT_ID }) : null,
  // MUT-2505 / MUT-2506: the business setup, for the setup page and connected apps.
  businessSetup: config.BUSINESS_SETUP ? { pageToken: config.SETUP_SERVICE_TOKEN ?? null, verifier: config.IDENTITY_PROJECT_ID ? createIdentityVerifier({ projectId: config.IDENTITY_PROJECT_ID }) : null, team: teamChecker } : null,
  malafatSignIn: config.MALAFAT_SIGN_IN ? { originTemplate: config.MALAFAT_ORIGIN_TEMPLATE, clientId: config.MALAFAT_SIGN_IN_CLIENT_ID } : null,
  accountantsPerProfileMax: config.ACCOUNTANTS_PER_PROFILE_MAX,
  shareLinks: config.SHARE_LINKS,
  shareLinksPerProfileMax: config.SHARE_LINKS_PER_PROFILE_MAX,
  periodDownloads: config.PERIOD_DOWNLOADS,
  documentsZipJob: config.DOCUMENTS_ZIP_JOB,
  documentsZipDirectMaxSeconds: config.DOCUMENTS_ZIP_DIRECT_MAX_SECONDS,
  periodPackLimits: { maxRows: config.PERIOD_PACK_MAX_ROWS, maxReceiptBytes: config.PERIOD_PACK_MAX_RECEIPT_BYTES },
  periodPackConcurrency: config.PERIOD_PACK_CONCURRENCY,
  billingGate: config.BILLING_GATE,
  billingTaxes: ourTaxes,
  twoFactorIssuingGate: config.TWO_FACTOR_ISSUING_GATE_ENABLED,
  // MUT-1151 (ADR-420): the burst thresholds that open a credential-stuffing incident.
  attackThresholds: { ipFailures: config.ATTACK_IP_FAILURES, siteFailures: config.ATTACK_SITE_FAILURES, callbackFailures: config.ATTACK_CALLBACK_FAILURES },
  invoicingForAll: config.INVOICING_FOR_ALL,
  agentAccessForAll: config.AGENT_ACCESS_FOR_ALL,
  malafatFirmIssuing: config.MALAFAT_FIRM_ISSUING,
  malafatMoneyRights: config.MALAFAT_MONEY_RIGHTS,
  // MUT-2419 (ADR-785): off until the portal's screens (MUT-2420) are out.
  invoicingJurisdictions,
  // MUT-702 Part B: the plans on sale; a limit refusal offers the upgrade only while they are.
  paymentsOpen: config.PAYMENTS_OPEN,
  planSales: config.PLAN_CHECKOUT,
  planCheckout: config.PLAN_CHECKOUT,
  maxOwnedProfiles: config.QA_MAX_OWNED_PROFILES,
  // MUT-1187: local QA only (config refuses these in production and staging); unset = the product limits.
  ...(config.QA_INVITE_RATE_PER_HOUR !== undefined
    ? {
        accountantInviteLimiter: limiterFor('accountantInvite', config.QA_INVITE_RATE_PER_HOUR, 3_600_000),
        ownerInviteLimiter: limiterFor('ownerInvite', config.QA_INVITE_RATE_PER_HOUR, 3_600_000),
        firmInviteOwnerLimiter: limiterFor('firmInviteOwner', config.QA_INVITE_RATE_PER_HOUR, 3_600_000),
        firmInviteFirmLimiter: limiterFor('firmInviteFirm', config.QA_INVITE_RATE_PER_HOUR, 86_400_000),
      }
    : {}),
  ...(config.QA_DOWNLOAD_MINT_PER_HOUR !== undefined
    ? { periodDownloadMintLimiter: limiterFor('periodDownloadMint', config.QA_DOWNLOAD_MINT_PER_HOUR, 3_600_000) }
    : {}),
  // MUT-419 (R11): a production operator run never mails links to a local address.
  trialMail: { refuseLoopbackLinks: config.NODE_ENV === 'production' },
  pilotEndMail: { mailCap: { daily: config.MAIL_DAILY_CAP, securityReserve: config.MAIL_SECURITY_RESERVE }, budget: config.PILOT_END_MAIL_DAILY_BUDGET, headroom: config.PILOT_END_MAIL_HEADROOM },
  retryWindowDays: config.BILLING_RETRY_WINDOW_DAYS,
  monthlySummaryDailySends: config.MONTHLY_SUMMARY_DAILY_SENDS,
  passwordHasher: createArgon2Hasher({
    memoryKiB: config.ARGON2_MEMORY_KIB,
    timeCost: config.ARGON2_TIME_COST,
    parallelism: config.ARGON2_PARALLELISM,
  }),
  ...(config.NODE_ENV === 'production' || config.NODE_ENV === 'staging' ? { allowedHosts: [...allowedHostsOf([config.PORTAL_ORIGIN, ...(webauthn?.origins ?? [])])] } : {}),
  sessions: {
    pepper: config.SESSION_TOKEN_PEPPER,
    idleMinutes: config.SESSION_IDLE_MINUTES,
    absoluteHours: config.SESSION_ABSOLUTE_HOURS,
    deviceIdleDays: config.DEVICE_SESSION_IDLE_DAYS,
    deviceAbsoluteDays: config.DEVICE_SESSION_ABSOLUTE_DAYS,
    // Plain-HTTP local development only; everywhere else the cookie is Secure and __Host- bound.
    secureCookie: config.NODE_ENV !== 'development',
    ...(config.PORTAL_ORIGIN ? { portalOrigin: config.PORTAL_ORIGIN } : {}),
    trustedProxyHops: config.TRUSTED_PROXY_HOPS,
    ...(config.FRONT_DOOR_TOKEN ? { frontDoorToken: config.FRONT_DOOR_TOKEN } : {}),
    ...(config.FORWARDER_TOKEN ? { forwarderToken: config.FORWARDER_TOKEN } : {}),
    legacyRedirect: config.PORTAL_LEGACY_REDIRECT,
  },
  signInThrottle,
  signInIpLimiter,
  webauthn,
  publicFxIpLimiter,
  stripe,
  // MUT-525 (D12, R6): offers.json, or the QA run's own coupon on a test server.
  offers: offersFor({ launch: config.BILLING_OFFER_COUPON_ID, stay: config.BILLING_STAY_COUPON_ID, pilot: config.BILLING_PILOT_COUPON_ID, comeback: config.BILLING_COMEBACK_COUPON_ID_ILS && config.BILLING_COMEBACK_COUPON_ID_USD ? { ILS: config.BILLING_COMEBACK_COUPON_ID_ILS, USD: config.BILLING_COMEBACK_COUPON_ID_USD } : undefined }),
  jobToken: config.MUTABA3A_JOB_TOKEN ?? null,
  partnerServiceTokens: { ...(config.MTHOOL_SERVICE_TOKEN ? { MTHOOL: config.MTHOOL_SERVICE_TOKEN } : {}), ...(config.MALAFAT_SERVICE_TOKEN ? { MALAFAT: config.MALAFAT_SERVICE_TOKEN } : {}), ...(config.SONDOK_SERVICE_TOKEN ? { SONDOK: config.SONDOK_SERVICE_TOKEN } : {}), ...(config.DOCS_SERVICE_TOKEN ? { DOCS: config.DOCS_SERVICE_TOKEN } : {}) },
  // MUT-1750 (epic MUT-1747): Sondok may be connected; dark unless PARTNER_APPS.
  partnerApps: config.PARTNER_APPS,
  // MUT-1783: change notices to connected apps; dark unless PARTNER_WEBHOOKS.
  partnerWebhooks: { on: config.PARTNER_WEBHOOKS },
  // MUT-1751: the suite's entitlements read; dark unless ENTITLEMENTS_API.
  entitlementsApi: config.ENTITLEMENTS_API,
  // MUT-1176: paired devices; dark unless ISSUING_DEVICES.
  issuingDevices: { on: config.ISSUING_DEVICES, origins: config.ISSUING_DEVICE_ORIGINS },
  oauth: config.OAUTH_DERIVE_KEY ? { deriveKey: config.OAUTH_DERIVE_KEY, limiters: oauthLimiters, agentLimiter, agentPersonLimiter } : null,
  stripeWebhookIpLimiter,
  billingSessionLimiter,
  mailer,
  emailWebhook: config.RESEND_WEBHOOK_SECRET && config.MAIL_FROM_ADDRESS ? { secret: config.RESEND_WEBHOOK_SECRET, fromDomain: config.MAIL_FROM_ADDRESS.split('@')[1]! } : null,
  emailWebhookIpLimiter,
  devOutbox: config.NODE_ENV !== 'production' ? memoryOutbox : null,
  selfService,
  // MUT-367: a declined person may write to the reply-to address (resend requires it; elsewhere a placeholder).
  signupReview: { digest: reviewDigest, supportAddress: config.MAIL_REPLY_TO ?? config.MAIL_FROM_ADDRESS ?? 'help@example.invalid' },
  portal: config.PORTAL_DIST_DIR ? { distDir: config.PORTAL_DIST_DIR } : null,
  appAssociation:
    config.APPLE_TEAM_ID && config.APPLE_BUNDLE_ID && config.ANDROID_PACKAGE_NAME && config.ANDROID_SHA256_FINGERPRINTS
      ? {
          appleTeamId: config.APPLE_TEAM_ID,
          appleBundleId: config.APPLE_BUNDLE_ID,
          androidPackageName: config.ANDROID_PACKAGE_NAME,
          androidSha256Fingerprints: config.ANDROID_SHA256_FINGERPRINTS.split(','),
        }
      : null,
  fxRates,
  registry,
  taxAuthority,
  uniformFileSoftware: { registrationNumber: config.UNIFORM_FILE_REGISTRATION_NUMBER, houseVatId: config.SOFTWARE_HOUSE_VAT_ID, houseName: config.SOFTWARE_HOUSE_NAME },
  // MUT-667 (ADR-544): official rates for documents in a foreign currency (read only while issuing_foreign_currency is granted).
  representativeRates: { url: config.BOI_RATES_URL, timeoutMs: config.BOI_RATES_TIMEOUT_MS },
  manualAllocationUrl: config.TAX_AUTHORITY_MANUAL_ALLOCATION_URL ?? null,
  reporter,
  minimumBuild: {
    ios: { min: config.IOS_MIN_BUILD, recommended: config.IOS_RECOMMENDED_BUILD },
    android: { min: config.ANDROID_MIN_BUILD, recommended: config.ANDROID_RECOMMENDED_BUILD },
    disabled: config.MIN_BUILD_CHECK_DISABLED,
  },
  maintenance: config.MAINTENANCE_MODE,
});
if (localAttachments) logger.warn({ dir: config.ATTACHMENTS_DIR }, 'ATTACHMENTS_DRIVER=local: attachments are stored on this machine (dev and QA only)');
else if (!config.ATTACHMENTS_BUCKET) logger.warn('ATTACHMENTS_BUCKET is not set (nor ATTACHMENTS_DRIVER=local); attachments routes answer 503');
if (!stripe) logger.warn('STRIPE_SECRET_KEY/STRIPE_WEBHOOK_SECRET are not set; the Stripe webhook, reconcile and billing sessions answer 503');
const registrationWarning = registrationNumberWarning(config);
if (registrationWarning) logger.warn(registrationWarning);
if (!config.MUTABA3A_JOB_TOKEN) logger.warn('MUTABA3A_JOB_TOKEN is not set; /jobs/* answers 503');
if (receiptReading) logger.info({ dispatch: config.READ_QUEUE ? 'cloud-tasks' : 'inline' }, 'SERVER_OCR is on; every uploader\'s receipts are read');
if (!receiptReadVerifier) logger.info('READ_OIDC_AUDIENCE/API_ORIGIN or READ_INVOKER_SA/SWEEP_INVOKER_SA are not set; POST /jobs/v1/receipts/read answers 503');
if (config.MAILER === 'noop') logger.warn('MAILER is noop; no mail is sent (password notices included)');
if (!documentSigner) logger.info('ISSUING_SIGNER is off; issued-document PDFs answer 503 SIGNING_NOT_CONFIGURED (the draft preview still prints)');
else if (documentSigner.kind === 'dev') logger.info('ISSUING_SIGNER is dev; issued-document PDFs are signed by a throwaway development authority, never a legal original');
else {
  // MUT-641 (review): who signs and until when; a certificate near or past its end is said at every start.
  const status = signerStatus(documentSigner, new Date());
  logger[status.level](status.details, status.message);
  // MUT-855 (D8): one revocation round for the signer chain at start, without holding the boot.
  if (config.ISSUING_SIGNATURE_LEVEL !== 'B-T' && documentSigner.revocationStatus) {
    void documentSigner.revocationStatus(new Date()).then((revocation) => logger[revocation.level](revocation.details, revocation.message));
  }
}
if (config.DEVICE_SIGNUP) logger.info('DEVICE_SIGNUP is on; the phone can create an account from an emailed code (MUT-1044)');
if (config.DEVICE_SIGNUP_CAPTCHA) logger.info('DEVICE_SIGNUP_CAPTCHA is on; a create ask from the phone needs a passing Turnstile token (MUT-1045)');
if (config.SIGNUP_BARMAJIYAT_ONLY) logger.info('SIGNUP_BARMAJIYAT_ONLY is on; a new account is made only through Barmajiyat');
if (!config.SELF_SIGNUP_ENABLED) logger.info('SELF_SIGNUP_ENABLED is off; POST /v1/signups answers 404 (recovery still works)');
if (!config.OPERATOR_ALERT_EMAIL) logger.warn('OPERATOR_ALERT_EMAIL is not set; no signup review digest is mailed');
if (config.EMAIL_DOMAIN_CHECKER === 'fixture') logger.info('EMAIL_DOMAIN_CHECKER is fixture; signup domains are judged from the .example table, not DNS');
if (!config.TURNSTILE_SECRET) logger.warn('TURNSTILE_SECRET is not set; signup and recovery fail their check (403 CHECK_FAILED)');
if (!config.RESEND_WEBHOOK_SECRET) logger.warn('RESEND_WEBHOOK_SECRET is not set; the Resend webhook answers 503');
if (!config.PORTAL_DIST_DIR) logger.warn('PORTAL_DIST_DIR is not set; serving API only, no hosted portal');
if (!reporter.enabled) {
  logger.warn(config.SENTRY_DSN
    ? `error reports are off here (NODE_ENV=${config.NODE_ENV}, SENTRY_ENABLED=${config.SENTRY_ENABLED ?? 'unset'}); errors are logged but not reported`
    : 'SENTRY_DSN is not set; errors are logged but not reported');
}
if (config.MAINTENANCE_MODE) logger.warn('MAINTENANCE_MODE is on; every phone request answers 503 MAINTENANCE');
if (!webauthn) logger.info('WEBAUTHN_RP_ID is not set; passkey routes answer 404');
if (!config.APPLE_TEAM_ID) logger.warn('APPLE_TEAM_ID/APPLE_BUNDLE_ID/ANDROID_PACKAGE_NAME/ANDROID_SHA256_FINGERPRINTS are not set; no app-association files served');

// MUT-463: HOST (local QA sets 127.0.0.1) or, unset, every interface.
const server = startServer(app.fetch, config, (info) => {
  logger.info({ address: info.address, port: info.port, env: config.NODE_ENV, keyEnvironment: config.API_KEY_ENVIRONMENT }, 'mutaba3a-api listening');
});
// MUT-228: production runs one instance, so every deploy starts with an empty rate cache. Fill it now
// rather than on the first phone's request; a failure is logged and the first request tries again.
void fxRates.warm();

// MUT-56: with no SCANNER_URL (dev and local QA, never a deployed service) there is no Cloud Scheduler, so the fake scanner's
// sweep runs here every 5 s: an upload reads "Checking" for a moment, then CLEAN (or INFECTED, for the EICAR test string).
if (config.ATTACHMENT_SCAN && !config.SCANNER_URL && (config.ATTACHMENTS_BUCKET || localAttachments)) {
  const devScanner = new FakeScanner();
  const devStorage = localAttachments ?? new GcsAttachmentStorage(config.ATTACHMENTS_BUCKET!, undefined, config.QUARANTINE_BUCKET ?? null);
  setInterval(() => {
    runSweep({ store, storage: devStorage, scanner: devScanner, logger }, () => new Date(), 4_000).catch((err) => logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'dev scan sweep failed'));
  }, 5_000).unref();
}

const pruneTimer = setInterval(() => {
  const now = new Date();
  rateLimiter.prune(now);
  signInThrottle.prune(now);
  signInIpLimiter.prune(now);
  publicFxIpLimiter.prune(now);
  stripeWebhookIpLimiter.prune(now);
  billingSessionLimiter.prune(now);
  emailWebhookIpLimiter.prune(now);
  makhzanWebhookIpLimiter.prune(now);
  selfService.ipLimiter.prune(now);
  selfService.addressMinuteLimiter.prune(now);
  selfService.addressDayLimiter.prune(now);
  selfService.deviceSignupAskLimiter.prune(now);
  selfService.deviceSignupMailLimiter.prune(now);
  selfService.deviceSignupCreateLimiter.prune(now);
  for (const limiter of Object.values(oauthLimiters)) limiter.prune(now);
  agentLimiter.prune(now);
  agentPersonLimiter.prune(now);
}, 60_000);
pruneTimer.unref();
const mailPruneTimer = setInterval(() => {
  void store.email.pruneDeliveries(new Date(Date.now() - MAIL_LOG_RETENTION_MS)).catch((err: unknown) => logger.error({ err }, 'mail send log prune failed'));
  // MUT-2052 (ADR-745): campaign sends and clicks, 13 months.
  void store.mailMeasurement.prune(new Date(Date.now() - MAIL_MEASUREMENT_RETENTION_MS)).catch((err: unknown) => logger.error({ err }, 'mail measurement prune failed'));
  void store.accountSetup.pruneSignupLinks(new Date(Date.now() - SIGNUP_LINK_RETENTION_MS)).catch((err: unknown) => logger.error({ err }, 'signup link prune failed'));
  // MUT-618 (D3): sign-in codes live 10 minutes; rows go a day after they expire.
  void store.signInCodes.prune(new Date(Date.now() - SIGN_IN_CODE_POLICY.pruneAfterExpiryHours * 3_600_000)).catch((err: unknown) => logger.error({ err }, 'sign-in code prune failed'));
  // MUT-710 (ADR-274 §3): two-step challenges live 10 minutes; rows go a day after they expire.
  void store.twoFactor.pruneChallenges(new Date(Date.now() - TWO_FACTOR_POLICY.pruneAfterExpiryHours * 3_600_000)).catch((err: unknown) => logger.error({ err }, 'two-step challenge prune failed'));
  // MUT-1151 (ADR-420): failure windows, seen security alerts and long-unused sign-in devices.
  void pruneSecurity(store, new Date()).catch((err: unknown) => logger.error({ err }, 'security alert prune failed'));
  // MUT-115 (D5): challenges live 5 minutes; anything expired is dead weight.
  void store.passkeys.pruneChallenges(new Date()).catch((err: unknown) => logger.error({ err }, 'passkey challenge prune failed'));
}, MAIL_PRUNE_EVERY_MS);
mailPruneTimer.unref();
// MUT-367 (D27): aligned to the UTC hour, so a review waits at most about an hour to be announced. MUT-737 (ADR-289):
// none with OPEN_SIGNUP on (no sign-up waits for review).
const digestSweep = scheduleReviewDigest(reviewDigest, { openSignup: config.OPEN_SIGNUP, now: () => new Date() });

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'shutting down');
  clearInterval(pruneTimer);
  clearInterval(mailPruneTimer);
  digestSweep?.stop();
  await shutdownAndFlush({
    stopAccepting: () => server.close(),
    // MUT-735: the last minute of route statistics goes in once no request is accepted, before the database goes.
    disconnect: async () => {
      await routeMeter.flush();
      await store.disconnect();
    },
    reporter,
    exit: (code) => process.exit(code),
    logError: (message, error) => logger.error({ err: error }, String(message)),
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
