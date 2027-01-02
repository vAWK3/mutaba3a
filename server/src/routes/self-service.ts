import { sanitizeSiteAcquisition, type SiteAcquisition } from '../analytics/site-acquisition.js';
import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { generateSetupToken, setupLinkOrigin, setupUrl } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import type { MailHealth } from '../email/mail-health.js';
import { answerNoEarlierThan, recoveryPurposeOf, SELF_SERVICE_POLICY, SYSTEM_CLOCK, type MonotonicClock } from '../auth/self-service.js';
import { isSamePortalOrigin, requestClientIp, sessionDigest } from '../auth/sessions.js';
import { createTurnstileVerifier, TURNSTILE_TEST_SECRETS, type TurnstileAction, type TurnstileVerifier } from '../auth/turnstile.js';
import { normalizeEmail } from '../auth/users.js';
import type { Mailer, MailTemplateId, SendInput } from '../email/ports.js';
import { createFixtureDomainChecker } from '../email/domains/fixture-checker.js';
import { createDomainScreen, type DomainScreen } from '../email/domains/screen.js';
import { DOMAIN_CHECK_BUDGET_MS } from '../email/domains/dns-checker.js';
import type { EmailDomainClass } from '../repositories/ports.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { limiterFor, type PrunableRateLimiter, type RateLimiter } from '../rate-limit.js';
import { StateConflict } from '../repositories/memory.js';
import type { LedgerStore, SignupConsent, UserLocale, UserRecord, WantedPlan } from '../repositories/ports.js';
import { CURRENT_TERMS, type CurrentTerms } from '../legal.js';
import { staleTerms } from '../terms-acceptance.js';
import { MORE_CURRENCIES_ON } from '../money.js';
import { AccountRecoveryRequestSchema, DeviceSignInCodeRequestSchema, ErrorEnvelopeSchema, SelfServiceAcceptedSchema, SelfServiceDoorsSchema, SignInCodeRequestSchema, SignupRequestSchema } from '../schemas.js';
import { DEVICE_SIGNUP_POLICY, deviceSignupLinkDigest, generateSignInCode, mailsSignInCode, SIGN_IN_CODE_POLICY, signInCodeDigest } from '../auth/sign-in-code.js';
import { signInLinkOf } from './account-setup.js';
import { linkForCode, PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from '../partners/program.js';

/**
 * MUT-366 (ADR-159 §3–§7, ADR-175): the two public routes that let a person in without the operator.
 *
 *   POST /v1/signups            mails a SIGNUP link (or "you already have an account"); behind SELF_SIGNUP_ENABLED
 *   POST /v1/account-recovery   mails a RESET link (or SETUP, for an account that never set a password)
 *
 * Both answer 202 {status:"sent"} for every address, no earlier than a fixed floor, so neither the answer nor its
 * timing says whether an account exists (ADR-037 §4). Refusals that depend only on the request (the switch, the
 * origin, the client's address, the body, the bot check, the address's budget) answer at once. Every link ends on
 * the ADR-088 /setup page and redeem; nothing here signs anyone in.
 */
export interface SelfServiceOptions {
  /** SIGNUP_BARMAJIYAT_ONLY (MUT-2598): MTB3A's own sign-up (web and phone) is closed. Absent = off. */
  barmajiyatOnly?: boolean;
  /** SELF_SIGNUP_ENABLED. Off: POST /v1/signups answers 404 (recovery is never behind it). */
  signupEnabled: boolean;
  /** MUT-595: MALAFAT_SIGN_IN, published on the doors. */
  malafatSignIn?: boolean;
  /** BAR-38: Sign in with Barmajiyat is open (an Identity verifier is configured), published on the doors. Absent = false. */
  barmajiyatSignIn?: boolean;
  /** BAR-77: the passkey service's kill switch (false = the Passkey link is hidden). Absent = no switch, the door stays on. */
  barmajiyatPasskeyDoor?: () => Promise<boolean>;
  /** BAR-38: the email-code service is configured, published on the doors. Absent = false. */
  barmajiyatLinkCode?: boolean;
  /** MUT-731: STARTER_PLAN, published on the doors so the landing describes the free plan only while it is on. Absent = false. */
  starterPlan?: boolean;
  /** MUT-737 (ADR-289): OPEN_SIGNUP, published on the doors (the operator console reads it). Absent = false. */
  openSignup?: boolean;
  /** MUT-1072: EMAIL_RECEIPTS with EMAIL_RECEIPTS_ALL_PAID, published on the doors (the phone and portal show the feature to paid plans). Absent = false. */
  emailReceipts?: boolean;
  /** MUT-1064: BOOKS_CHECK with BOOKS_CHECK_PUBLIC, published on the doors (the website's Books check block). Absent = false. */
  booksCheck?: boolean;
  /** MUT-1467 (ADR-470): SUPPORT_DESK_ENABLED, set by createApp from its `supportDesk`, published on the doors. Absent = false. */
  support?: boolean;
  /** MUT-2318 (ADR-724): EMAIL_FIRST_SIGN_IN, published on the doors (the new sign-in and sign-up screens). Absent = false. */
  emailFirstSignIn?: boolean;
  /**
   * MUT-368 (D1): this server really mails links: a mailer other than noop and a Turnstile secret. GET /v1/self-service
   * reports it, so the portal shows no door that can only fail. Absent = false. Recovery itself stays on either way.
   */
  mailsLinks?: boolean;
  /** MUT-889: whether a recovery mail can go out now; folded into `recovery`. Absent = always (tests). */
  mailHealth?: MailHealth;
  turnstile: TurnstileVerifier;
  /** Per client address, both routes (D6). */
  ipLimiter: RateLimiter;
  /** Per normalised address, both routes, whether or not an account exists (D6). */
  addressMinuteLimiter: RateLimiter;
  addressDayLimiter: RateLimiter;
  /**
   * `screenMs` (MUT-367, D25 as built): the signup answer also covers the domain screen's budget, measured from before
   * the screen, so neither a cache hit nor the branch work shows in the timing. Absent = 0 (tests with short floors).
   */
  floors: { signupMs: number; recoveryMs: number; screenMs?: number };
  /** The floor's clock (D8). Defaults to performance.now and setTimeout. */
  clock?: MonotonicClock;
  /**
   * MUT-367 (ADR-159 §7a): the business-email screen. index.ts passes the configured one (DNS + RDAP in production);
   * absent, the fixture checker answers (tests, QA), so no test ever asks real DNS.
   */
  domainScreen?: DomainScreen;
  /**
   * MUT-1044 (ADR-378): DEVICE_SIGNUP. On (with signup, OPEN_SIGNUP and mail), the phone's create ask (a `partnerCode`
   * on POST /v1/device-sign-in-codes) mails an address with no account a code that creates it. Absent = off.
   */
  deviceSignup?: boolean;
  /**
   * MUT-1045 (ADR-378 §9): DEVICE_SIGNUP_CAPTCHA. On, a create ask needs a passing `turnstileToken` (action
   * "device-signup"), checked by `turnstile` exactly as POST /v1/signups checks its own, before any address budget is
   * spent. Sign-in asks never need one. Off or absent: the token is ignored (phones that send none keep working).
   */
  deviceSignupCaptcha?: boolean;
  /** MUT-1044: create asks per client address per day (DEVICE_SIGNUP_POLICY.askIpPerDay). Absent = built here. */
  deviceSignupAskLimiter?: RateLimiter;
  /** MUT-1044: create-code mails server-wide per day (DEVICE_SIGNUP_POLICY.mailsPerDay). Absent = built here. */
  deviceSignupMailLimiter?: RateLimiter;
  /** MUT-1044: accounts the code sign-in creates per client address per day (DEVICE_SIGNUP_POLICY.createIpPerDay). Absent = built by createApp. */
  deviceSignupCreateLimiter?: RateLimiter;
  /** MUT-2234: create-code mails per recipient domain per day (webmail and other domains each have their own cap). Absent = built here. */
  deviceSignupDomainLimiters?: { webmail: RateLimiter; other: RateLimiter };
  /** MUT-2234: called once a day per scope when a create-mail cap refuses (the alert); `domain` only for the per-domain cap. */
  onCreateMailCap?: (scope: 'global' | 'domain', domain?: string) => void;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * MUT-1044 (ADR-378): the phone may create accounts only where every web sign-up opens at once on Starter (OPEN_SIGNUP,
 * which config allows only with STARTER_PLAN) and a code can really be mailed. Config refuses DEVICE_SIGNUP without
 * them; this is the same rule for servers composed in code (tests, the portal's local mode).
 */
export function deviceSignupOpen(options: Pick<SelfServiceOptions, 'deviceSignup' | 'signupEnabled' | 'openSignup' | 'mailsLinks' | 'barmajiyatOnly'>): boolean {
  return Boolean(!options.barmajiyatOnly && options.deviceSignup && options.signupEnabled && options.openSignup && options.mailsLinks);
}

/** The last phone build that doesn't read `barmajiyatSignupOnly`: 0.15.0+57 on both platforms (58 is the first that does). */
const LAST_BUILD_WITH_OWN_SIGNUP = 57;

/**
 * MUT-2598: an older phone answers `signup` with its own "Create account", whose code is never mailed while new accounts
 * are made only through Barmajiyat. It is told signup is closed, so it hides that link. Its email-first screen has no
 * "Continue with Barmajiyat" (58 adds it), so a new person makes the account on the web or after updating. Every phone
 * since MUT-293 names its platform and build.
 */
export function phoneHasOnlyOwnSignup(header: (name: string) => string | undefined): boolean {
  const platform = header('x-app-platform');
  return (platform === 'ios' || platform === 'android') && Number.parseInt(header('x-app-build') ?? '', 10) <= LAST_BUILD_WITH_OWN_SIGNUP;
}

/** MUT-1044: the per-day limiters the phone's create path uses, built once per server. */
export function deviceSignupLimiters(): { deviceSignupAskLimiter: PrunableRateLimiter; deviceSignupMailLimiter: PrunableRateLimiter; deviceSignupCreateLimiter: PrunableRateLimiter } {
  return {
    deviceSignupAskLimiter: limiterFor('deviceSignupAsk', DEVICE_SIGNUP_POLICY.askIpPerDay, DAY_MS),
    deviceSignupMailLimiter: limiterFor('deviceSignupMail', DEVICE_SIGNUP_POLICY.mailsPerDay, DAY_MS),
    deviceSignupCreateLimiter: limiterFor('deviceSignupCreate', DEVICE_SIGNUP_POLICY.createIpPerDay, DAY_MS),
  };
}

/** A branch's mail, still sending: wrapped, because an async function would otherwise wait for it. */
interface PendingMail {
  sending: Promise<void>;
}

/** The production budgets, and Turnstile's always-pass test secret: index.ts passes the configured verifier. */
export function defaultSelfServiceOptions(): SelfServiceOptions {
  return {
    signupEnabled: false,
    turnstile: createTurnstileVerifier({ secret: TURNSTILE_TEST_SECRETS.pass }),
    ipLimiter: limiterFor('selfServiceIp', SELF_SERVICE_POLICY.ipPerHour, HOUR_MS),
    addressMinuteLimiter: limiterFor('addressMinute', SELF_SERVICE_POLICY.addressPerMinute),
    addressDayLimiter: limiterFor('addressDay', SELF_SERVICE_POLICY.addressPerDay, 24 * HOUR_MS),
    floors: { signupMs: SELF_SERVICE_POLICY.signupFloorMs, recoveryMs: SELF_SERVICE_POLICY.recoveryFloorMs, screenMs: DOMAIN_CHECK_BUDGET_MS },
    deviceSignup: false,
    ...deviceSignupLimiters(),
  };
}

/**
 * The configured business-email screen (index.ts builds it at boot), or the fixture one, built on first use: it reads
 * the vendored lists from disk, which the portal's local mode (createApp in a browser or jsdom) must never do just by
 * composing the app. MUT-1753: shared with the sign-up from a Barmajiyat account.
 */
export function domainScreenOf(options: Pick<SelfServiceOptions, 'domainScreen'>, deps: { now: () => Date; logger: Logger }): () => DomainScreen {
  let fallback: DomainScreen | null = null;
  return () => options.domainScreen ?? (fallback ??= createDomainScreen({ checker: createFixtureDomainChecker(deps.now), now: deps.now, logger: deps.logger }));
}

/** MUT-1753: SELF_SIGNUP_ENABLED off, one answer for every way to start an account. */
export function signupClosed(): ApiError {
  return new ApiError('NOT_FOUND', 'Signup is not open');
}

/** MUT-367: an address the screen refuses, one answer for every way to start an account. */
export function emailNotAccepted(reason: string): ApiError {
  return new ApiError('EMAIL_NOT_ACCEPTED', 'Please use a permanent work email address', { reason });
}

export interface SelfServiceRouteDependencies {
  store: LedgerStore;
  settings: SessionSettings;
  mailer: Mailer;
  logger: Logger;
  options: SelfServiceOptions;
  /** The app's clock (the fixture screen's "today"). */
  now: () => Date;
  /** MUT-580: the partner program's switches (a /join code rides the SIGNUP link). Absent = off. */
  partnerProgram?: PartnerProgramConfig;
  /** MUT-2318: the terms a sign-up screen's `consent.termsVersion` must name. Absent = CURRENT_TERMS. */
  terms?: CurrentTerms;
}

const SIGNUPS_PATH = '/v1/signups';
const RECOVERY_PATH = '/v1/account-recovery';
const DOORS_PATH = '/v1/self-service';
/** MUT-618 (ADR-256 D2): the portal's ask (Turnstile) and the phone's (budgets only, D1). */
const SIGN_IN_CODE_PATH = '/v1/sign-in-codes';
const DEVICE_SIGN_IN_CODE_PATH = '/v1/device-sign-in-codes';
const MINUTE_MS = 60_000;

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

const accepted = { description: 'Accepted. The same answer for every address, whether or not it has an account', content: { 'application/json': { schema: SelfServiceAcceptedSchema } } };

export function selfServiceRoutes(deps: SelfServiceRouteDependencies): OpenAPIHono<AppEnv> {
  const { store, settings, mailer, logger, options } = deps;
  const terms = deps.terms ?? CURRENT_TERMS;
  /** MUT-2318 (ADR-724): the sign-up screen's terms box names the current terms, else 409; the address plays no part. */
  const checkedConsent = (consent: SignupConsent | undefined): SignupConsent | undefined => {
    if (consent && consent.termsVersion !== terms.version) throw staleTerms(terms);
    return consent;
  };
  const clock = options.clock ?? SYSTEM_CLOCK;
  const domainScreen = domainScreenOf(options, { now: deps.now, logger });
  // MUT-1044 (ADR-378): the phone's create path.
  const deviceSignup = deviceSignupOpen(options);
  const fallbackLimiters = options.deviceSignupAskLimiter && options.deviceSignupMailLimiter ? null : deviceSignupLimiters();
  const deviceSignupAskLimiter = options.deviceSignupAskLimiter ?? fallbackLimiters!.deviceSignupAskLimiter;
  const deviceSignupMailLimiter = options.deviceSignupMailLimiter ?? fallbackLimiters!.deviceSignupMailLimiter;
  const domainLimiters = options.deviceSignupDomainLimiters ?? {
    webmail: limiterFor('deviceSignupMailWebmail', DEVICE_SIGNUP_POLICY.mailsPerWebmailDomainPerDay, DAY_MS),
    other: limiterFor('deviceSignupMailDomain', DEVICE_SIGNUP_POLICY.mailsPerOtherDomainPerDay, DAY_MS),
  };
  const app = new OpenAPIHono<AppEnv>();

  // MUT-368 (D1): the doors, before anything else; public, no origin check (a GET changes nothing), never cached.
  // MUT-369 (D2): readable from any site, so the landing (another origin) can show "Create an account" only while
  // signup is open. Two public booleans that name no account, and no credentials are allowed, so `*` exposes nothing.
  // No preflight is answered: the landing's request must stay CORS-simple (a GET with no custom headers, D17).
  app.openapi(
    createRoute({
      method: 'get',
      path: DOORS_PATH,
      tags: ['Sessions'],
      summary: 'Which self-service doors this server opens: signup, and recovery by email (says nothing about any account)',
      security: [],
      responses: { 200: { description: 'The doors', content: { 'application/json': { schema: SelfServiceDoorsSchema } } } },
    }),
    async (c) => {
      const mails = options.mailsLinks ?? false;
      c.header('Access-Control-Allow-Origin', '*');
      // MUT-2598: with sign-up only through Barmajiyat, the door is open when that sign-up is (no mail needed).
      const barmajiyatOnly = options.barmajiyatOnly ?? false;
      const signup = options.signupEnabled && (barmajiyatOnly ? (options.barmajiyatSignIn ?? false) && !phoneHasOnlyOwnSignup((name) => c.req.header(name)) : mails);
      return c.json({ signup, ...(barmajiyatOnly ? { barmajiyatSignupOnly: true } : {}), recovery: mails && (options.mailHealth ? await options.mailHealth.healthy() : true), malafatSignIn: options.malafatSignIn ?? false, barmajiyatSignIn: options.barmajiyatSignIn ?? false, ...(options.barmajiyatSignIn && options.barmajiyatPasskeyDoor ? { barmajiyatPasskeyDoor: await options.barmajiyatPasskeyDoor() } : {}), barmajiyatLinkCode: options.barmajiyatLinkCode ?? false, signInCode: mails, starterPlan: options.starterPlan ?? false, openSignup: options.openSignup ?? false, deviceSignupCaptcha: deviceSignup && Boolean(options.deviceSignupCaptcha), emailReceipts: options.emailReceipts ?? false, booksCheck: options.booksCheck ?? false, support: options.support ?? false, emailFirstSignIn: options.emailFirstSignIn ?? false, ...(MORE_CURRENCIES_ON ? { newCurrencies: true as const } : {}) }, 200);
    },
  );

  // The switch answers before the body is validated, so a closed signup is a 404 whatever is sent (D10).
  app.use(SIGNUPS_PATH, async (_c, next) => {
    // MUT-2598: and with sign-up only through Barmajiyat, this one is closed whatever the switch says.
    if (!options.signupEnabled || options.barmajiyatOnly) throw signupClosed();
    await next();
  });

  /** Same origin, then the client address's budget. */
  async function guard(c: Context<AppEnv>, now: Date, purpose = 'self-service'): Promise<string> {
    if (!isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Use the MTB3A portal itself');
    return ipBudget(c, now, purpose);
  }

  /** The client address's budget; MUT-618's asks keep their own, so asking for codes never spends /recover's. */
  async function ipBudget(c: Context<AppEnv>, now: Date, purpose: string): Promise<string> {
    const ip = requestClientIp((name) => c.req.header(name), settings);
    refuseIfLimited(c, await options.ipLimiter.check(`${purpose}:${ip}`, now));
    return ip;
  }

  /** The address's budgets (D6), under the caller's key. */
  async function addressBudget(c: Context<AppEnv>, key: string, now: Date): Promise<void> {
    refuseIfLimited(c, await options.addressMinuteLimiter.check(key, now));
    refuseIfLimited(c, await options.addressDayLimiter.check(key, now));
  }

  /** The bot check (Turnstile, for this action); 403 CHECK_FAILED unless it passes. An empty token never passes. */
  async function botCheck(ip: string, token: string, action: TurnstileAction): Promise<void> {
    // Review #1: the key is ours. The request id comes from the client's X-Request-Id, and Cloudflare answers a repeated
    // (token, key) pair with the first verdict, so a client-chosen key would let one solved token pass again and again.
    const passed = await options.turnstile.verify(token, { ip: ip === 'unknown' ? null : ip, action, idempotencyKey: randomUUID() });
    if (!passed) throw new ApiError('CHECK_FAILED', 'The check didn’t pass; try again');
  }

  /** The bot check, then the address's budgets: a request without a passing token never spends a person's budget. */
  async function checkAndBudget(c: Context<AppEnv>, input: { ip: string; email: string; token: string; action: TurnstileAction; now: Date }): Promise<void> {
    await botCheck(input.ip, input.token, input.action);
    await addressBudget(c, `${input.action === 'sign-in-code' ? 'sign-in-code' : 'self-service'}:${input.email}`, input.now);
  }

  /** A mail outcome never changes the answer; a throw is a bug, logged, and still the same answer. */
  async function send<T extends MailTemplateId>(input: SendInput<T>): Promise<void> {
    try {
      const result = await mailer.send(input);
      if (result.status !== 'sent') logger.info({ template: input.template, outcome: result.status }, 'self-service mail not sent');
    } catch (err) {
      logger.error({ err, template: input.template }, 'self-service mail failed');
    }
  }

  /**
   * Runs one branch so that nothing it does can change the answer (review #3, #4). Its store work is awaited, and a
   * failure is logged, never thrown: only one branch reaches each store call, so an early 500 would name the branch.
   * Its mail is given until the floor and then left to finish in the background: a slow provider (up to Resend's 5 s
   * timeout) would otherwise hold only the branches that mail past the floor.
   */
  async function runBranch(c: Context<AppEnv>, startedMs: number, floorMs: number, branch: () => Promise<PendingMail | null>) {
    let mail: Promise<void> | null = null;
    try {
      mail = (await branch())?.sending ?? null;
    } catch (err) {
      logger.error({ err, path: c.req.path, requestId: c.get('requestId') }, 'self-service branch failed; answered as usual');
    }
    if (mail) await Promise.race([mail, clock.sleep(Math.max(0, startedMs + floorMs - clock.now()))]);
    const overshootMs = await answerNoEarlierThan(startedMs, floorMs, clock);
    // R4: a branch slower than the floor can be told apart by its timing; say so, so the floor can be raised.
    if (overshootMs > 0) logger.warn({ path: c.req.path, floorMs, overshootMs }, 'self-service answer ran past its floor');
    return c.json({ status: 'sent' as const }, 202);
  }

  const origin = (c: Context<AppEnv>) => setupLinkOrigin(settings.portalOrigin, c.req.url).replace(/\/+$/, '');

  app.openapi(
    createRoute({
      method: 'post',
      path: SIGNUPS_PATH,
      tags: ['Sessions'],
      summary: 'Ask for an account: mails a link that finishes creating it (SELF_SIGNUP_ENABLED; same answer for every address)',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: SignupRequestSchema } } } },
      responses: {
        202: accepted,
        400: errorResponse('EMAIL_NOT_ACCEPTED: details.reason is disposable (a throwaway service) or no-mail (the domain takes no mail). Depends only on the address; nothing is sent (MUT-367)'),
        403: errorResponse('CROSS_SITE_REQUEST, or CHECK_FAILED (the Turnstile check, action "signup")'),
        404: errorResponse('NOT_FOUND: signup is not open on this server'),
        409: errorResponse('TERMS_VERSION_STALE (MUT-2318): consent.termsVersion is not the current terms; details.current names it. Depends only on the request'),
        422: errorResponse('Validation failed'),
        429: errorResponse('RATE_LIMITED: this client or this address asked too often; details.retryAfterSeconds'),
      },
    }),
    async (c) => {
      const now = c.get('now')();
      const ip = await guard(c, now);
      const body = c.req.valid('json');
      const consent = checkedConsent(body.consent);
      const email = normalizeEmail(body.email);
      await checkAndBudget(c, { ip, email, token: body.turnstileToken, action: 'signup', now });
      // MUT-367 (ADR-159 §7a): the business-email screen, for every address alike, before anything is issued. A refusal
      // depends only on the address. The floor runs from before the screen and covers its budget too (D25 as built,
      // code review): a cached domain answers no faster than a fresh one, and the branches still get a full floor.
      const startedMs = clock.now();
      const screened = await domainScreen().screen(email);
      if (screened.kind === 'refused') throw emailNotAccepted(screened.reason);
      const domain = { domainClass: screened.domainClass, domainReasons: screened.reasons };
      const floorMs = options.floors.signupMs + (options.floors.screenMs ?? 0);
      return runBranch(c, startedMs, floorMs, () => signupBranch(c, { email, locale: body.locale, now, domain, partnerCode: body.partnerCode, wantedPlan: body.wantedPlan, acquisition: sanitizeSiteAcquisition(body.acquisition), consent }));
    },
  );

  /** The branch's store work; resolves to its mail, still sending, or null when it mails nothing. */
  async function signupBranch(
    c: Context<AppEnv>,
    input: { email: string; locale: UserLocale; now: Date; domain: { domainClass: EmailDomainClass; domainReasons: string[] }; partnerCode?: string | undefined; wantedPlan?: WantedPlan | undefined; acquisition?: SiteAcquisition | null; consent?: SignupConsent | undefined },
  ): Promise<PendingMail | null> {
    // D15: a suppressed address gets nothing, not even a token.
    if (await store.email.isSuppressed(input.email)) return null;
    const holder = await store.users.findByEmail(input.email);
    if (holder) {
      // D16: a disabled account is pointed nowhere (recovery can't help it). MUT-367 (D8): one waiting for review is
      // told it exists, like an active one: signing in then shows the waiting screen.
      if (holder.status === 'DISABLED') return null;
      return { sending: send({
        to: holder.email,
        template: 'account-exists',
        locale: input.locale,
        vars: { signInLink: signInLinkOf(settings, c.req.url), recoverLink: `${origin(c)}/recover` },
        idempotencyKey: `account-exists:${holder.id}:${c.get('requestId')}`,
      }) };
    }
    const token = generateSetupToken();
    // MUT-580 (ADR-374): an existing account (above) is never attributed; a new one keeps the code on its link. A code
    // that opens nothing is dropped silently: the answer is the same either way.
    const partnerLink = await linkForCode(store, deps.partnerProgram ?? PARTNER_PROGRAM_OFF, input.partnerCode);
    const link = await store.accountSetup.issueSignup({
      email: input.email,
      locale: input.locale,
      tokenDigest: sessionDigest(settings.pepper, token),
      at: input.now,
      expiresAt: new Date(input.now.getTime() + SELF_SERVICE_POLICY.signupLinkHours * HOUR_MS),
      ...input.domain,
      ...(partnerLink ? { partnerLinkId: partnerLink.id } : {}),
      ...(input.wantedPlan ? { wantedPlan: input.wantedPlan } : {}),
      // MUT-2266 (ADR-703): the site page that brought the ask, enums only; the redeem copies it to the account.
      ...(input.acquisition ? { acquisition: input.acquisition } : {}),
      // MUT-2318 (ADR-724): the screen's two boxes; the redeem records them. An existing account (above) never reaches here.
      ...(input.consent ? { consent: input.consent } : {}),
    });
    return {
      sending: send({
        to: input.email,
        template: 'finish-signup',
        locale: input.locale,
        vars: { link: setupUrl(origin(c), token), validHours: SELF_SERVICE_POLICY.signupLinkHours },
        idempotencyKey: `signup:${link.id}`,
      }),
    };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: RECOVERY_PATH,
      tags: ['Sessions'],
      summary: 'Forgot your password: mails a link that sets a new one (same answer for every address; nothing changes until it is used)',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: AccountRecoveryRequestSchema } } } },
      responses: {
        202: accepted,
        403: errorResponse('CROSS_SITE_REQUEST, or CHECK_FAILED (the Turnstile check, action "recover")'),
        422: errorResponse('Validation failed'),
        429: errorResponse('RATE_LIMITED: this client or this address asked too often; details.retryAfterSeconds'),
      },
    }),
    async (c) => {
      const startedMs = clock.now();
      const now = c.get('now')();
      const ip = await guard(c, now);
      const body = c.req.valid('json');
      const email = normalizeEmail(body.email);
      await checkAndBudget(c, { ip, email, token: body.turnstileToken, action: 'recover', now });
      return runBranch(c, startedMs, options.floors.recoveryMs, () => recoveryBranch(c, { email, locale: body.locale, now }));
    },
  );

  async function recoveryBranch(c: Context<AppEnv>, input: { email: string; locale: UserLocale | undefined; now: Date }): Promise<PendingMail | null> {
    if (await store.email.isSuppressed(input.email)) return null;
    const person = await store.users.findByEmail(input.email);
    const purpose = person ? recoveryPurposeOf(person) : null;
    if (!person || !purpose) return null;
    // MUT-765 (ADR-294): an account an accountant created and nobody claimed is claimed only with his link and code. A
    // code-less recovery link would skip the code (the wrong-recipient guard) and cancel his link; the neutral answer only.
    // One that was claimed and then locked by the operator is opened again by the operator's link (MUT-2864).
    if (person.passwordHash === null && (await store.provision.originOf(person.id))) return null;
    const hours = purpose === 'RESET' ? SELF_SERVICE_POLICY.recoveryResetHours : SELF_SERVICE_POLICY.recoverySetupHours;
    const token = generateSetupToken();
    const expiresAt = new Date(input.now.getTime() + hours * HOUR_MS);
    let linkId: string;
    try {
      // ADR-088 §3: no lock. The current password, sessions and any operator link keep working until the link is used.
      const link = await store.accountSetup.issue({
        userId: person.id,
        tokenDigest: sessionDigest(settings.pepper, token),
        purpose,
        at: input.now,
        expiresAt,
        lock: false,
        mailed: true,
        audit: await recoveryAudit(c, person, { purpose, expiresAt }),
      });
      linkId = link.id;
    } catch (err) {
      // Disabled between the read and the issue: the same as disabled before it.
      if (err instanceof StateConflict) return null;
      throw err;
    }
    return {
      sending: send({
        to: person.email,
        template: purpose === 'RESET' ? 'reset-password' : 'finish-setup',
        locale: input.locale ?? person.locale,
        // MUT-2598: a SETUP link is a never-claimed account's, which /setup claims with Barmajiyat while the switch is on.
        vars: { link: setupUrl(origin(c), token), validHours: hours, ...(options.barmajiyatOnly && purpose === 'SETUP' ? { barmajiyat: true } : {}) },
        idempotencyKey: `recovery:${linkId}`,
      }),
    };
  }

  // MUT-618 (ADR-256): "Email me a sign-in code". Every address gets a code row and the same 202 no earlier than the
  // recovery floor (D3, AC2); only an account that could sign in gets the mail (D4). The portal's ask is same-origin and
  // Turnstile-checked like /recover; the phone's has neither (D1: the address and IP budgets are the control).
  const signInCodeResponses = {
    202: accepted,
    403: errorResponse('CROSS_SITE_REQUEST, or CHECK_FAILED (the Turnstile check, action "sign-in-code")'),
    422: errorResponse('Validation failed'),
    429: errorResponse('RATE_LIMITED: this client or this address asked too often; details.retryAfterSeconds'),
  };

  app.openapi(
    createRoute({
      method: 'post',
      path: SIGN_IN_CODE_PATH,
      tags: ['Sessions'],
      summary: 'Email me a sign-in code: mails a 6-digit code that works once for 10 minutes (same answer for every address) (MUT-618)',
      description: 'Sign in with it through POST /v1/sessions/code. A new code cancels the older one. Budgets: 10 an hour per client address, 1 a minute and 5 a day per email address.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: SignInCodeRequestSchema } } } },
      responses: signInCodeResponses,
    }),
    async (c) => {
      const startedMs = clock.now();
      const now = c.get('now')();
      const ip = await guard(c, now, 'sign-in-code');
      const body = c.req.valid('json');
      const email = normalizeEmail(body.email);
      await checkAndBudget(c, { ip, email, token: body.turnstileToken, action: 'sign-in-code', now });
      return runBranch(c, startedMs, options.floors.recoveryMs, () => signInCodeBranch({ email, locale: body.locale, now, client: 'portal' }));
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: DEVICE_SIGN_IN_CODE_PATH,
      tags: ['Device sessions'],
      summary: 'Email me a sign-in code, from the phone app (same answer for every address) (MUT-618); with partnerCode (MUT-1044) or consent (MUT-2330), Create an account',
      description:
        'As POST /v1/sign-in-codes without the Turnstile token or the origin check; the same address and IP budgets, shared with it. Sign in through POST /v1/device-sessions/code. ' +
        'MUT-1044 (ADR-378): `partnerCode` makes it a create ask. Every create ask also spends 5 a day per client address, passes the sign-up domain screen (400 EMAIL_NOT_ACCEPTED, the address alone decides) and answers no earlier than the floor plus the screen\'s budget. With DEVICE_SIGNUP on, an address with no account is mailed a code that creates the account when it is signed in with. ' +
        'MUT-1045 (ADR-378 §9): with DEVICE_SIGNUP_CAPTCHA on, a create ask also needs `turnstileToken` (action device-signup, from the portal\'s /device-check page), checked before any budget is spent (403 CHECK_FAILED). A sign-in ask never needs it. ' +
        'MUT-2330 (ADR-724): `consent` without `partnerCode` is the phone\'s own sign-up: while DEVICE_SIGNUP is open it is a create ask under every guard above (captcha, the 5-a-day network budget, the domain screen, the per-domain and server-wide mail caps, the floor), and the code it mails creates the account at POST /v1/device-sessions/code with the terms and the marketing answer recorded. An address that has an account gets its ordinary sign-in code and the consent is ignored. A `consent.termsVersion` that is not the current terms is 409 TERMS_VERSION_STALE, whatever the address. DEVICE_SIGNUP closed: the ask is a plain sign-in ask.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: DeviceSignInCodeRequestSchema } } } },
      responses: {
        202: accepted,
        400: errorResponse('EMAIL_NOT_ACCEPTED (a create ask only): details.reason is disposable or no-mail. Depends only on the address; nothing is sent (MUT-1044)'),
        403: errorResponse('CHECK_FAILED (a create ask only, while DEVICE_SIGNUP_CAPTCHA is on): the Turnstile check, action device-signup, is missing or didn’t pass; nothing is sent (MUT-1045)'),
        409: errorResponse('TERMS_VERSION_STALE (MUT-2318): consent.termsVersion is not the current terms; details.current names it. Depends only on the request'),
        422: signInCodeResponses[422],
        429: errorResponse('RATE_LIMITED: this client or this address asked too often; details.retryAfterSeconds. details.reason is CREATE_LIMIT when it is this network\'s 5 create asks a day (MUT-1045); the wait of any other budget carries none'),
      },
    }),
    async (c) => {
      const startedMs = clock.now();
      const now = c.get('now')();
      const ip = await ipBudget(c, now, 'sign-in-code');
      const body = c.req.valid('json');
      const consent = checkedConsent(body.consent);
      const email = normalizeEmail(body.email);
      // MUT-2330 (ADR-724): a create ask is the partner's (`partnerCode`, MUT-1044) or, while DEVICE_SIGNUP is open, the
      // phone's own sign-up (`consent`); both pass the same guards below. Neither depends on the address.
      const createAsk = body.partnerCode !== undefined || (consent !== undefined && deviceSignup);
      // MUT-1045 (ADR-378 §9): with DEVICE_SIGNUP_CAPTCHA on, a create ask passes the bot check first, as POST
      // /v1/signups does, so a request without a passing token never spends a person's budget. A sign-in ask never reads it.
      if (createAsk && options.deviceSignupCaptcha) await botCheck(ip, body.turnstileToken ?? '', 'device-signup');
      await addressBudget(c, `sign-in-code:${email}`, now);
      if (!createAsk) return runBranch(c, startedMs, options.floors.recoveryMs, () => signInCodeBranch({ email, locale: body.locale, now, client: 'app' }));
      // MUT-1044 (ADR-378): a create ask. Its own client-address budget and the sign-up screen, both depending only on
      // the request, then the same branch: whether this address has an account shows neither in the answer nor in its
      // timing (the floor runs from before the screen and covers its budget, as POST /v1/signups).
      refuseIfLimited(c, await deviceSignupAskLimiter.check(`device-signup:${ip}`, now), 'CREATE_LIMIT');
      const screenStartedMs = clock.now();
      const screened = await domainScreen().screen(email);
      if (screened.kind === 'refused') throw new ApiError('EMAIL_NOT_ACCEPTED', 'Please use a permanent email address', { reason: screened.reason });
      const create: CreateAsk = { partnerCode: body.partnerCode, consent, domain: { domainClass: screened.domainClass, domainReasons: screened.reasons } };
      const floorMs = options.floors.recoveryMs + (options.floors.screenMs ?? 0);
      return runBranch(c, screenStartedMs, floorMs, () => signInCodeBranch({ email, locale: body.locale, now, client: 'app', create }));
    },
  );

  /**
   * Issues the address's code (cancelling the older one), and mails it only to an account that could sign in.
   * MUT-1044 (ADR-378): on a create ask (`create`), an address with no account, not suppressed, while DEVICE_SIGNUP is
   * open and the day's create mails last, also gets a SIGNUP link bound to it (no user row until the code is typed,
   * ADR-175 §2), expiring with the code and carrying the partner link; and the code is mailed. An existing account is
   * never attributed (ADR-374 §4): its code is the ordinary one.
   */
  async function signInCodeBranch(input: {
    email: string;
    locale: UserLocale | undefined;
    now: Date;
    client: 'portal' | 'app';
    create?: CreateAsk;
  }): Promise<PendingMail | null> {
    const person = await store.users.findByEmail(input.email);
    const suppressed = await store.email.isSuppressed(input.email);
    const mails = mailsSignInCode(person, input.now) && !suppressed;
    const code = generateSignInCode();
    const expiresAt = new Date(input.now.getTime() + SIGN_IN_CODE_POLICY.validMinutes * MINUTE_MS);
    const creates = input.create !== undefined && person === null && !suppressed && deviceSignup && (await createMailAllowed(input.now, input.email, input.create.domain.domainClass));
    if (creates) await issueDeviceSignupLink({ email: input.email, locale: input.locale ?? 'ar', code, at: input.now, expiresAt, create: input.create! });
    const issued = await store.signInCodes.issue({
      email: input.email,
      userId: mails && person ? person.id : null,
      codeDigest: signInCodeDigest(settings.pepper, input.email, code),
      at: input.now,
      expiresAt,
    });
    // D1: the evidence to revisit the phone's bot check on. Never the address or the code. MUT-1044: and the create asks.
    logger.info({ client: input.client, mailed: mails || creates, create: input.create !== undefined, creates, ...(input.create ? { kind: input.create.partnerCode !== undefined ? 'partner' : 'self' } : {}) }, 'sign_in_code.requested');
    if (creates) {
      return {
        sending: send({
          to: input.email,
          template: 'sign-in-code',
          locale: input.locale ?? 'ar',
          vars: { code, validMinutes: SIGN_IN_CODE_POLICY.validMinutes },
          idempotencyKey: `sign-in-code:${issued.id}`,
        }),
      };
    }
    if (!mails || !person) return null;
    return {
      sending: send({
        to: person.email,
        template: 'sign-in-code',
        locale: input.locale ?? person.locale,
        vars: { code, validMinutes: SIGN_IN_CODE_POLICY.validMinutes },
        // One mail per code (a resend is a new row). The key is logged, so it names the row, never the code.
        idempotencyKey: `sign-in-code:${issued.id}`,
      }),
    };
  }

  /** MUT-1044: the server-wide create-mail budget; spent only by an ask that would otherwise mail a create code. */
  const alertedCaps = new Set<string>();
  function alertCap(now: Date, scope: 'global' | 'domain', domain?: string): void {
    const key = `${now.toISOString().slice(0, 10)}:${scope}:${domain ?? ''}`;
    if (alertedCaps.has(key)) return;
    alertedCaps.add(key);
    options.onCreateMailCap?.(scope, domain);
  }

  /**
   * MUT-2234: the recipient domain's share of the day first (so a refused domain spends none of the server-wide budget),
   * then the server-wide budget. Either refusing sends no mail, and raises the alert once a day.
   */
  async function createMailAllowed(now: Date, email: string, domainClass: EmailDomainClass): Promise<boolean> {
    const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
    const domainDecision = await (domainClass === 'WEBMAIL' ? domainLimiters.webmail : domainLimiters.other).check(`device-signup:mail:${domain}`, now);
    if (!domainDecision.allowed) {
      logger.warn({ limit: domainDecision.limit, domain }, 'device_signup.mail_domain_cap_reached');
      alertCap(now, 'domain', domain);
      return false;
    }
    const decision = await deviceSignupMailLimiter.check('device-signup:mail', now);
    if (!decision.allowed) {
      logger.warn({ limit: decision.limit }, 'device_signup.mail_cap_reached');
      alertCap(now, 'global');
    }
    return decision.allowed;
  }

  /**
   * MUT-1044 (ADR-378): the SIGNUP link the code sign-in redeems. Its token is derived from the address and the code
   * under the pepper and never leaves the server, so only POST /v1/device-sessions/code, holding the code, finds it. A
   * code that opens no partner link attributes nothing (dropped silently, ADR-374 §10); absent, the address's newest
   * open link hands its own on, as a second web ask does.
   */
  async function issueDeviceSignupLink(input: { email: string; locale: UserLocale; code: string; at: Date; expiresAt: Date; create: CreateAsk }): Promise<void> {
    const partnerLink = input.create.partnerCode !== undefined ? await linkForCode(store, deps.partnerProgram ?? PARTNER_PROGRAM_OFF, input.create.partnerCode) : null;
    await store.accountSetup.issueSignup({
      email: input.email,
      locale: input.locale,
      tokenDigest: deviceSignupLinkDigest(settings.pepper, input.email, input.code),
      at: input.at,
      expiresAt: input.expiresAt,
      ...input.create.domain,
      ...(partnerLink ? { partnerLinkId: partnerLink.id } : {}),
      // MUT-2330 (ADR-724): the phone's sign-up screen's two boxes; the code sign-in that creates the account records them.
      ...(input.create.consent ? { consent: input.create.consent } : {}),
    });
  }

  /** `user.setup_link_issued`, as the operator's links are, but by the system on the person's request. */
  async function recoveryAudit(c: Context<AppEnv>, person: UserRecord, link: { purpose: 'SETUP' | 'RESET'; expiresAt: Date }) {
    return (await store.memberships.listByUser(person.id)).map((m) => ({
      organizationId: m.organizationId,
      actorType: 'SYSTEM' as const,
      actorId: null,
      action: 'user.setup_link_issued',
      entityType: 'user',
      entityId: person.id,
      metadata: { purpose: link.purpose, expiresAt: link.expiresAt.toISOString(), via: 'recovery' },
      requestId: c.get('requestId'),
    }));
  }

  return app;
}

/**
 * A create ask (MUT-1044, MUT-2330): the partner's code when it came through a /join link, the sign-up screen's answers
 * when the phone's own sign-up sent them (either or both), and the domain screen's verdict.
 */
interface CreateAsk {
  partnerCode?: string | undefined;
  consent?: SignupConsent | undefined;
  domain: { domainClass: EmailDomainClass; domainReasons: string[] };
}

/** `reason` (MUT-1045): names which budget refused (`details.reason`); absent, the plain wait the other budgets answer. */
function refuseIfLimited(c: Context<AppEnv>, decision: { allowed: boolean; retryAfterSeconds: number }, reason?: 'CREATE_LIMIT'): void {
  if (decision.allowed) return;
  c.header('Retry-After', String(decision.retryAfterSeconds));
  throw new ApiError('RATE_LIMITED', 'Too many requests; try again later', reason ? { retryAfterSeconds: decision.retryAfterSeconds, reason } : { retryAfterSeconds: decision.retryAfterSeconds });
}
