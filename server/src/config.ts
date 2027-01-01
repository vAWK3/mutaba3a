import { parseBillingTaxJurisdictions } from './billing/jurisdictions/index.js';
import { parseLiveJurisdictions } from './issuing/jurisdictions.js';
import { BOI_RATES_DEFAULT_URL } from './jurisdictions/index.js';
import { unreviewedCollectionCountries } from './collections/review.js';
import { isIP } from 'node:net';
import { dirname, isAbsolute, resolve } from 'node:path';
import { webauthnConfigOf } from './auth/webauthn.js';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { DEFAULT_HOLDOUT_PCT, DEFAULT_HOLDOUT_SALT } from './moments/holdout-defaults.js';
import { ARGON2_MINIMUMS } from './auth/users.js';
import { isUnownedDomain } from './email/ports.js';
import { isTurnstileTestSecret, TURNSTILE_TEST_SECRETS } from './auth/turnstile.js';
import { SELF_SERVICE_POLICY } from './auth/self-service.js';

/** Rates must not travel in cleartext; a local stub (tests, QA against a local server) may use plain http. */
function isHttpsOrLocalHttp(value: string): boolean {
  // zod runs a refine even after .url() has failed; a value URL can't parse is reported by .url().
  if (!URL.canParse(value)) return true;
  const url = new URL(value);
  return url.protocol === 'https:' || (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1'));
}

/** MUT-595: a firm's Malafat origin, http(s); production and staging must be https (checked with the environment below). */
function isMalafatOrigin(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === 'https:' || url.protocol === 'http:';
}

/** ADR-091 D5: the same EU-region rule as the Sentry module's sentry_key postcondition. */
export const SENTRY_EU_DSN =/^https:\/\/[A-Za-z0-9]+@[A-Za-z0-9.-]+\.ingest\.de\.sentry\.io\/\d+$/;

/**
 * MUT-472 (ADR-211): the values server/.env.example ships for secrets all start with "replace-with-", and each is long
 * enough to pass the 32-character minimum. A copied example must not boot a server anyone could sign in to as operator.
 */
const PLACEHOLDER_SECRET = /^replace-with-/i;

/** A secret of at least 32 characters that is not the .env.example placeholder; both messages name the variable. */
function secret(name: string) {
  return z
    .string()
    .min(32, `${name} must be at least 32 characters`)
    .refine((value) => !PLACEHOLDER_SECRET.test(value), `${name} is the placeholder from server/.env.example; put a real secret here (openssl rand -hex 32)`);
}

/**
 * Validated process configuration. Fails fast at boot with a readable list of
 * what is missing — a half-configured ledger service must not start.
 *
 * Nothing here is read anywhere else via `process.env`; every consumer takes
 * a `Config` so tests can construct one without touching the environment.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  /**
   * MUT-463: the address to listen on; local QA servers set 127.0.0.1. Unset = Node's default, every interface (Cloud
   * Run). IP addresses only: a name binds to its first resolved address, and localhost resolves to ::1 first on macOS.
   */
  HOST: z.string().refine((value) => isIP(value) !== 0, 'must be an IP address, such as 127.0.0.1').optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: z.string().url(),
  MUTABA3A_ADMIN_TOKEN: secret('MUTABA3A_ADMIN_TOKEN'),
  API_KEY_ENVIRONMENT: z.enum(['live', 'test']),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
  /**
   * MUT-872 (ADR-550): Upstash Redis (REST), where every rate-limit budget is counted so the limits hold across Cloud Run
   * instances. Both or neither; production and staging refuse to start without them. Unset = the in-process limiter
   * (dev, tests). Secret Manager in production (`mutaba3a-api-upstash-redis-rest-*`).
   */
  UPSTASH_REDIS_REST_URL: z.string().regex(/^https:\/\/[^\s/]+\/?$/, "must be the database's https REST URL").optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
  SERVICE_VERSION: z.string().min(1).default('0.0.0-dev'),
  /** Private GCS bucket for attachments (M6). Absent = attachments routes answer 503 ATTACHMENTS_NOT_CONFIGURED. */
  ATTACHMENTS_BUCKET: z.string().min(3).optional(),
  ATTACHMENTS_URL_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  /**
   * MUT-56: the malware scan of stored files. Off (the default) = files are served as before and nothing scans; on = every file
   * must be scanned clean before it can be served, which needs the scanner service (Terraform) and its signature mirror first.
   */
  ATTACHMENT_SCAN: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-56: the ClamAV scanner's Cloud Run URL. With ATTACHMENT_SCAN on, production and staging refuse a bucket without it. Unset in dev = the fake scanner. */
  SCANNER_URL: z.string().url().optional(),
  /** MUT-56 (D6): the bucket an infected object moves to. Production and staging refuse a bucket without it. */
  QUARANTINE_BUCKET: z.string().min(3).optional(),
  /** MUT-56: one scan's time limit; the default covers a scanner cold start. */
  SCAN_TIMEOUT_MS: z.coerce.number().int().min(10_000).max(250_000).default(120_000),
  /**
   * MUT-396: where attachment bytes live. Unset = GCS when ATTACHMENTS_BUCKET is set, else none (503). `local` keeps
   * them on disk under ATTACHMENTS_DIR and serves their signed URLs at /dev/attachments: for the dev server and local
   * QA only, refused in production and staging.
   */
  ATTACHMENTS_DRIVER: z.enum(['gcs', 'local']).optional(),
  /** MUT-396: the local driver's folder; relative paths are resolved against the server package, not the cwd. */
  ATTACHMENTS_DIR: z.string().min(1).default('.data/attachments'),
  /** MUT-228: the ECB reference-rate provider's `latest` endpoint, how long a snapshot is fresh, and how long to wait for it. */
  FX_RATES_URL: z
    .string()
    .url()
    .refine(isHttpsOrLocalHttp, 'must be https (plain http only for localhost or 127.0.0.1)')
    .default('https://api.frankfurter.dev/v1/latest'),
  FX_RATES_TTL_MINUTES: z.coerce.number().int().min(15).max(1440).default(240),
  FX_RATES_TIMEOUT_MS: z.coerce.number().int().min(500).max(10_000).default(3000),
  /** MUT-667 (ADR-544): the Bank of Israel SDMX endpoint for representative rates (a foreign-currency document's shekel equivalent). */
  BOI_RATES_URL: z
    .string()
    .url()
    .refine(isHttpsOrLocalHttp, 'must be https (plain http only for localhost or 127.0.0.1)')
    .default(BOI_RATES_DEFAULT_URL),
  BOI_RATES_TIMEOUT_MS: z.coerce.number().int().min(500).max(10_000).default(5000),
  /** MUT-642: Israel's open-data CKAN `datastore_search` (data.gov.il) and the two registries' resource ids. */
  DATA_GOV_IL_URL: z.string().url().refine(isHttpsOrLocalHttp, 'must be https (plain http only for localhost or 127.0.0.1)').default('https://data.gov.il/api/3/action/datastore_search'),
  DATA_GOV_IL_COMPANIES_RESOURCE: z.string().min(1).default('f004176c-b85f-4542-8901-7b3176f9a054'),
  DATA_GOV_IL_NONPROFITS_RESOURCE: z.string().min(1).default('be5b7935-3922-45d4-9638-08871b17ec95'),
  DATA_GOV_IL_TIMEOUT_MS: z.coerce.number().int().min(500).max(10_000).default(2500),
  /**
   * MUT-571/572 (ADR-264): the Tax Authority's Open API (SHAAM). Off unless TAX_AUTHORITY_ENV is set; `production` also
   * needs every value set explicitly (no sandbox defaults reach it). The client secret and the token key are secrets.
   */
  TAX_AUTHORITY_ENV: z.enum(['sandbox', 'production']).optional(),
  TAX_AUTHORITY_BASE_URL: z.string().url().refine(isHttpsOrLocalHttp, 'must be https (plain http only for localhost or 127.0.0.1)').optional(),
  /** MUT-1321: the unified-file services (upload links, file status) are on another host than the invoice services. */
  TAX_AUTHORITY_FILES_BASE_URL: z.string().url().refine(isHttpsOrLocalHttp, 'must be https (plain http only for localhost or 127.0.0.1)').optional(),
  TAX_AUTHORITY_CLIENT_ID: z.string().min(1).optional(),
  TAX_AUTHORITY_CLIENT_SECRET: z.string().min(1).optional(),
  TAX_AUTHORITY_REDIRECT_URI: z.string().url().optional(),
  TAX_AUTHORITY_SCOPE: z.string().min(1).default('invoices_scope'),
  /** The software's registration number (MUT-567); the sandbox accepts the spec's test value 987654321. */
  TAX_AUTHORITY_SOFTWARE_NUMBER: z.coerce.number().int().positive().optional(),
  TAX_AUTHORITY_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30_000).default(10_000),
  /**
   * MUT-569 (ADR-272): the uniform file's software fields (A000 1006, 1009, 1010). The registration certificate number
   * is zeros until MUT-567 issues it; the software house is the registering owner, Narabnd Studio Ltd (MUT-700), set in
   * Terraform (software_house_*). The defaults are placeholders, never a real company.
   */
  UNIFORM_FILE_REGISTRATION_NUMBER: z.string().regex(/^\d{8}$/, 'must be the 8-digit registration certificate number').default('00000000'),
  SOFTWARE_HOUSE_VAT_ID: z.string().regex(/^\d{9}$/, 'must be a 9-digit company number').default('000000000'),
  SOFTWARE_HOUSE_NAME: z.string().min(1).max(20).default('MTB3A'),
  /** Seals the stored tokens (AES-256-GCM). Outside production and staging, derived from the session pepper when unset. */
  TAX_AUTHORITY_TOKEN_KEY: secret('TAX_AUTHORITY_TOKEN_KEY').optional(),
  /**
   * MUT-992 (ADR-396 d2): seals employees' ID and passport numbers (AES-256-GCM). Outside production and staging, derived
   * from the session pepper when unset; required there while PAYROLL is on.
   */
  PAYROLL_PII_KEY: secret('PAYROLL_PII_KEY').optional(),
  /**
   * MUT-1406 (ADR-474 d3): seals business profiles' ID numbers (the tax identity, AES-256-GCM). Outside production and
   * staging, derived from the session pepper when unset; required there while CLIENT_IDENTITY is on.
   */
  PROFILE_PII_KEY: secret('PROFILE_PII_KEY').optional(),
  /**
   * MUT-710 (ADR-274 D4): seals two-step sign-in's authenticator secrets (AES-256-GCM) and keys its recovery-code digests.
   * Required on production and staging with no fallback (Terraform generates it, two_factor.tf); elsewhere derived
   * from the session pepper when unset.
   */
  TWO_FACTOR_SEAL_KEY: secret('TWO_FACTOR_SEAL_KEY').optional(),
  /**
   * MUT-838: earlier seal keys, comma separated, still used to open what they sealed and to look up recovery codes
   * (TWO_FACTOR_SEAL_KEY is always the newest). Rotate: put the new key in TWO_FACTOR_SEAL_KEY and the old one here,
   * deploy, run `npm run two-factor:reseal`, then drop the old key.
   */
  TWO_FACTOR_SEAL_KEY_PREVIOUS: z.string().optional(),
  /**
   * MUT-710 (ADR-274 D10): enforce the issuing gate (403 TWO_FACTOR_SETUP_REQUIRED on PUT /v1/issuer, issuing, the Tax
   * Authority connect and allocation decisions) only when exactly "true". Off by default until the portal and phone
   * screens that turn two-step sign-in on have shipped, so nobody already issuing is locked out. The second step at
   * sign-in, for people who turned it on, does not depend on it.
   */
  TWO_FACTOR_ISSUING_GATE_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // MUT-1151 (ADR-420): failed sign-ins in 10 minutes that open a credential-stuffing incident and page the operator.
  ATTACK_IP_FAILURES: z.coerce.number().int().min(5).max(10_000).default(30),
  ATTACK_CALLBACK_FAILURES: z.coerce.number().int().min(3).max(10_000).default(10),
  ATTACK_SITE_FAILURES: z.coerce.number().int().min(20).max(100_000).default(200),
  /**
   * MUT-736 (ADR-282): every business profile issues invoices, receipts and credit notes, with no operator grant; /v1/me
   * names `invoicing` in everyone's features, so shipped phone builds open issuing too. Only exactly "true" turns it
   * on. Off is the kill switch: the operator's per-person `invoicing` grant decides again.
   */
  INVOICING_FOR_ALL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-725 (ADR-513 d1, epic MUT-713): issuing on Malafat firms, for Partners and Bookkeepers. Only exactly "true" turns
   * it on. Off = today: every issuing route answers 404 on a firm Malafat syncs. Stays off until the portal and phone
   * screens (MUT-727, MUT-728) ship: the phone keys its issue offer on the server's answers (before-release.md).
   */
  MALAFAT_FIRM_ISSUING: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2856 (ADR-841): an owner of a Malafat firm gives each person See, Record or Manage on its money, and MTB3A reads
   * it on every call. Off (the default) = nothing is stored or read, and the role alone answers as before. On needs
   * TEAM_ACCESS: a right is given to somebody on the team, and leaving the team ends it.
   */
  MALAFAT_MONEY_RIGHTS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-740 (ADR-287 D4): the countries whose invoicing rules are live here, a comma list of ISO 3166-1 alpha-2 codes.
   * A profile whose issuer country isn't listed cannot save issuer details or issue. Default Israel, the only pack
   * there is; anything that isn't a code refuses the boot.
   */
  INVOICING_JURISDICTIONS: z
    .string()
    .default('IL')
    .transform((value, ctx) => {
      const live = parseLiveJurisdictions(value);
      if (!live) {
        ctx.addIssue({ code: 'custom', message: 'must be a comma list of two-letter country codes, e.g. IL or IL,SA' });
        return z.NEVER;
      }
      return live;
    }),
  /**
   * MUT-2740 (ADR-809): the countries whose tax we add to OUR OWN subscription prices, a comma list of ISO 3166-1
   * alpha-2 codes. Default none: we add no tax of our own. A code that isn't one, or a country with no layer in
   * `billing/jurisdictions`, refuses the boot. Not about customers' documents (INVOICING_JURISDICTIONS). Only
   * `billingTaxes` answers which are live; nothing else reads this. How to switch: docs/operations/billing-tax.md.
   */
  BILLING_TAX_JURISDICTIONS: z
    .string()
    .default('')
    .transform((value, ctx) => {
      try {
        return parseBillingTaxJurisdictions(value);
      } catch (err) {
        ctx.addIssue({ code: 'custom', message: (err as Error).message });
        return z.NEVER;
      }
    }),
  /**
   * MUT-731 (ADR-284): the free Starter plan. Only exactly "true" turns it on: anyone with nothing else covering them is
   * ACTIVE on Starter (instead of read-only or locked), new sign-ups get no trial, and Starter's hard caps refuse with
   * 409 PLAN_LIMIT. Goes on with MUT-702 Part B (the paid plans can be bought) and only after the phone build that
   * understands PLAN_LIMIT is live (brief §5). Off is today's product exactly. The landing (ADR-283) reads the same
   * switch through GET /v1/self-service `starterPlan`.
   */
  STARTER_PLAN: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1102 (epic MUT-1101, ADR-388, plan T16): the pilot's end. Only exactly "true" turns it on: a pilot grant that
   * ended by expiry keeps its tier for 7 Asia/Jerusalem days (the pilot grace), GET /v1/billing reports the pilot's stage,
   * and (MUT-1104, MUT-1105, MUT-1107) the pilot-end mails, push and offer run. Off is today's product exactly. Switched
   * on in the release before 28 Jan 2027, after a production dry run.
   */
  PILOT_END: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2812 (Basel, 2026-12-31): a business connected to Malafat pays for MTB3A like any other. Only exactly "true" turns it on:
   * the connection then covers a business only while its Malafat grant runs. Off is today's product exactly. The grants
   * come first (`npm run billing:malafat-grants`), or every connected business loses its plan at once.
   */
  MALAFAT_PAYS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1104 (ADR-388, plan T9): the pilot-end mail run's own budget inside MAIL_DAILY_CAP, which every mail shares: at most this
   * many mails per run, and the run stops early when the global window's room (daily cap less the security reserve less what
   * was sent in the last 24 hours) falls under PILOT_END_MAIL_HEADROOM, so sign-up and recovery mail keep room. Unsent
   * mails go the next day (the latest stage due is what a person gets).
   */
  PILOT_END_MAIL_DAILY_BUDGET: z.coerce.number().int().min(1).max(10_000).default(30),
  PILOT_END_MAIL_HEADROOM: z.coerce.number().int().min(0).max(10_000).default(20),
  /**
   * MUT-737 (ADR-289): open sign-up. Only exactly "true" turns it on: every verified self-service sign-up the domain
   * screen lets through opens ACTIVE on Starter (no operator review, no review digest); the domain class is kept as a
   * risk signal on the `user.signed_up` audit entry. Refused without STARTER_PLAN (a free 14-day trial for any webmail
   * address is TD-213's abuse case). Off: webmail and unverified domains wait for review, as before.
   */
  OPEN_SIGNUP: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2318 (epic MUT-2316, ADR-724): the email-first sign-in and the sign-up screen with its terms and marketing boxes
   * (portal MUT-2319, phone MUT-2320), published as `emailFirstSignIn` on GET /v1/self-service. Recording the boxes'
   * answers never depends on it. Only "true" turns it on.
   */
  EMAIL_FIRST_SIGN_IN: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1044 (ADR-378): the phone's Create an account. Only exactly "true" turns it on: a create ask (a `partnerCode` on
   * POST /v1/device-sign-in-codes) mails an address with no account a code, and signing in with it creates the account,
   * with no Turnstile unless DEVICE_SIGNUP_CAPTCHA (the per-address, per-client-address and server-wide budgets, the domain
   * screen and the mailbox proof are the control). Refused without SELF_SIGNUP_ENABLED and OPEN_SIGNUP. Off: the phone signs in existing accounts only.
   */
  DEVICE_SIGNUP: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1045 (ADR-378 §9): the Turnstile check on the phone's Create an account. Only exactly "true" turns it on: a
   * create ask (a `partnerCode` on POST /v1/device-sign-in-codes) then needs a passing `turnstileToken` (action
   * "device-signup"), verified as POST /v1/signups verifies its own (403 CHECK_FAILED). Sign-in asks never need one.
   * Refused without DEVICE_SIGNUP and an explicit TURNSTILE_SECRET. Off (default): the token is ignored, so phone
   * builds that send none keep working; turn it on once the minimum supported phone build sends it.
   */
  DEVICE_SIGNUP_CAPTCHA: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-702 Part B (ADR-288): Solo, Business and Firm on sale through Checkout (GET /v1/billing `plans`, and Starter's
   * limit refusals offer the upgrade). Only exactly "true" turns it on. Off: only the legacy Freelancer Checkout, as
   * today. Goes on with MUT-703 (the offers per plan), after the live catalog run and Stripe Tax's Israel registration.
   */
  PLAN_CHECKOUT: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * ADR-811: whether anyone can pay. Only exactly "true" opens it; missing or off, nothing here sells: no Checkout, no
   * card page, no charge, no price, no mail that invites to buy, whatever PLAN_CHECKOUT and BILLING_ENGINE say. Reading,
   * ending, grants and Stripe's webhooks go on.
   */
  PAYMENTS_OPEN: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2421 (ADR-816): GBP, EGP, LBP and KWD. Only exactly "true" accepts and offers them; off, the server answers as
   * it did before them. money.ts reads it when it loads; listed here so a mistyped value stops the start. On only once
   * the phone build with MUT-2820 is out (docs/operations/before-release.md), and it stays on: rows may carry the codes.
   */
  MORE_CURRENCIES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-734 (ADR-291; MUT-704 AC1/AC6): Solo, Business and Firm enforce their business count, as Starter does: past it
   * the person picks which stay active (the rest read-only) and creating another is 409 PLAN_LIMIT businesses. Only
   * exactly "true" turns it on; off = only Starter's count is enforced (today). On with the pricing release (plan Q2).
   */
  PAID_BUSINESS_CAPS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-733 (ADR-293): Solo and Business monthly meters (documents, scans) refuse at the cap with 409 PLAN_LIMIT, after a
   * one-time gift per account (POST /v1/billing/over-cap-gift). Firm stays soft. Only exactly "true" turns it on. On only
   * after PLAN_CHECKOUT, MUT-734's plan change and the phone build that shows the gift (plan §7).
   */
  PAID_HARD_CAPS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-711 (ADR-273): where a business requests an allocation number by hand when MTB3A can't (shown on the review
   * step). Read with or without TAX_AUTHORITY_ENV. The default is the Tax Authority's own site until the exact page is
   * confirmed (open item on MUT-711).
   */
  TAX_AUTHORITY_MANUAL_ALLOCATION_URL: z.string().url().refine((u) => u.startsWith('https://'), 'must be https').optional(),
  /** argon2id cost for user passwords (MUT-37). Never below OWASP profile 1. */
  ARGON2_MEMORY_KIB: z.coerce.number().int().min(ARGON2_MINIMUMS.memoryKiB).default(ARGON2_MINIMUMS.memoryKiB),
  ARGON2_TIME_COST: z.coerce.number().int().min(ARGON2_MINIMUMS.timeCost).default(ARGON2_MINIMUMS.timeCost),
  ARGON2_PARALLELISM: z.coerce.number().int().min(ARGON2_MINIMUMS.parallelism).default(ARGON2_MINIMUMS.parallelism),
  /** HMAC key for session-token digests (MUT-38). Secret Manager; rotating it signs every user out. */
  SESSION_TOKEN_PEPPER: secret('SESSION_TOKEN_PEPPER'),
  SESSION_IDLE_MINUTES: z.coerce.number().int().min(5).max(1440).default(120),
  SESSION_ABSOLUTE_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  /** Device-session (MUT-64) lifetime: longer than a browser session because capture happens days apart. */
  DEVICE_SESSION_IDLE_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  DEVICE_SESSION_ABSOLUTE_DAYS: z.coerce.number().int().min(1).max(730).default(180),
  /** The portal's public origin; non-GET session requests must come from it. Unset = compare with the request's own origin. */
  PORTAL_ORIGIN: z.string().url().optional(),
  /**
   * MUT-468: the website's origin (https://<apex>, Terraform sets it from config/hosts.json at stage live), for the
   * Privacy link in every mail's footer. Unset = mails carry no Privacy link. An https origin only: no path, no query.
   */
  WEBSITE_ORIGIN: z
    .string()
    .url()
    .refine(isHttpsOrigin, 'must be an https origin with no path, e.g. https://example.com')
    .optional(),
  /**
   * MUT-115 (ADR-190, D2): the WebAuthn relying-party ID, the apex domain (Terraform sets it from config/hosts.json at
   * stages live/redirect). Unset = no passkeys: every passkey route answers 404. WEBAUTHN_ORIGINS (comma list)
   * replaces the derived origins (PORTAL_ORIGIN and https://<rp id>) for local development; each must be the RP ID or
   * a subdomain of it.
   */
  WEBAUTHN_RP_ID: z.string().min(1).optional(),
  WEBAUTHN_ORIGINS: z.string().min(1).optional(),
  /** How many proxies in front of the service append to X-Forwarded-For (Cloud Run front end = 1; a load balancer adds one). */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  /** Built hosted-portal assets (MUT-45), mounted by the Dockerfile. Unset = the server serves no portal, API-only. */
  PORTAL_DIST_DIR: z.string().min(1).optional(),
  /** iOS/Android app-association files (MUT-111): all four or none — see the superRefine below. */
  APPLE_TEAM_ID: z.string().min(1).optional(),
  APPLE_BUNDLE_ID: z.string().min(1).optional(),
  ANDROID_PACKAGE_NAME: z.string().min(1).optional(),
  /** Comma-separated SHA-256 cert fingerprints (debug + upload-key at minimum, MUT-114). Split into an array in index.ts. */
  ANDROID_SHA256_FINGERPRINTS: z.string().min(1).optional(),
  /**
   * MUT-293: the lowest phone build still served, per platform. Absent = that
   * platform is never gated. `*_RECOMMENDED_BUILD` is the softer "update
   * available" ceiling below which the phone gets a nudge, not a block.
   */
  IOS_MIN_BUILD: z.coerce.number().int().positive().optional(),
  ANDROID_MIN_BUILD: z.coerce.number().int().positive().optional(),
  IOS_RECOMMENDED_BUILD: z.coerce.number().int().positive().optional(),
  ANDROID_RECOMMENDED_BUILD: z.coerce.number().int().positive().optional(),
  /** Instant kill switch for the minimum-build gate, independent of the floor values — a misconfigured floor is undone by flipping this, not editing/redeploying the floor itself. */
  // MUT-457: only "true" turns it on (never z.coerce.boolean, which reads "false" as true and switched the gate off).
  MIN_BUILD_CHECK_DISABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-551 (release gate RF-2): the phone app's maintenance switch. Only "true" turns it on: every phone request answers 503 MAINTENANCE. */
  MAINTENANCE_MODE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-326 (ADR-155 D3): the custom domain's front door proves itself with this secret
   * (Secret Manager, written by server/infrastructure/frontdoor). Needs PORTAL_ORIGIN.
   * Unset = no front door: every request is judged exactly as before.
   */
  FRONT_DOOR_TOKEN: secret('FRONT_DOOR_TOKEN').optional(),
  /**
   * MUT-487 (ADR-232, R5/D9): the legacy run.app forwarder's secret (Secret Manager, generated by Terraform in the
   * new project, a copy mounted on the forwarder). A request carrying it is judged by the client IP it hands over,
   * and nothing else: it never counts as the front door. Unset = no forwarder is trusted.
   */
  FORWARDER_TOKEN: secret('FORWARDER_TOKEN').optional(),
  /**
   * MUT-326 stage "redirect": portal page visits that bypass the front door go to the
   * same-origin carry-over page, which sends them on to PORTAL_ORIGIN. Only "true" turns
   * it on (never z.coerce.boolean, which reads "false" as true). Needs FRONT_DOOR_TOKEN.
   */
  PORTAL_LEGACY_REDIRECT: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-255/389: the receipts library (/v1/receipts*, and deleting an expense keeps its receipts To review). MUT-659:
   * on by default for everyone (dev, QA and every deploy); only "false" turns it off, the way back to before MUT-255.
   */
  RECEIPTS_LIBRARY: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  /**
   * MUT-441 (D3): the deploy-level kill switch for the server reading receipts. On, every uploader's receipts are
   * read (MUT-659 dropped the per-person grant). Needs OCR_URL, and outside development and tests READ_QUEUE (Terraform
   * server_ocr_enabled). Only "true" turns it on, as above.
   */
  SERVER_OCR: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1332 (ADR-462): the kill switch for server-made receipt thumbnails (default on). Off: no thumbnail is asked for or
   * made; those already made are still served. They are made only from files scanned CLEAN, so nothing happens while
   * ATTACHMENT_SCAN is off.
   */
  RECEIPT_THUMBNAILS: z.enum(['on', 'off']).default('on').transform((v) => v === 'on'),
  /**
   * MUT-791: reading bank and card statements into transactions (epic MUT-790). Reads on the receipts' OCR service and
   * queue, so it needs SERVER_OCR. Ships dark: only "true" turns it on.
   */
  BANK_STATEMENTS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1158 (Basel, 2026-12-03): connecting your own AI is on for everyone; each person has an off switch. Off = the operator's `agent_access` grant decides. */
  AGENT_ACCESS_FOR_ALL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-507 (epic MUT-1294, ADR-448): the invoice inbox, invoices a business issued in its own POS or ERP read into
   * To-review items. Reads on the receipts' OCR service and queue, so it needs SERVER_OCR. Ships dark: only "true" turns it on.
   */
  INVOICE_INBOX: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1294 (ADR-448 decision 29): with INVOICE_INBOX on, the inbox opens for everyone (no `invoice_inbox` grant
   * needed). Off (the default): only for people the operator granted it to.
   */
  INVOICE_INBOX_FOR_ALL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1297 (ADR-458): invoice copies by email, a per-profile address whose mail becomes invoice-inbox items. Needs
   * INVOICE_INBOX (the items are the inbox's) and the inbound intake (INBOUND_HMAC_SECRET, the Worker's). Ships dark:
   * only "true" turns it on.
   */
  INVOICE_COPIES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1014 (epic MUT-1006): the deploy-level switch for the receipt AI fallback, Claude on Vertex AI filling a
   * receipt's date, total and vendor when OCR can't. It runs inside the receipt reads, so it needs SERVER_OCR, and
   * VERTEX_PROJECT to call Vertex (the QA fake model needs neither). Ships dark: only "true" turns it on. Whose receipts
   * may go is the API's own gate (opt-in, plan, cap; MUT-1013), never this switch alone.
   */
  RECEIPT_AI: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1361 (ADR-536): the AI step on statement rows (clean vendor, vendor, category, a wider link), one AI read per
   * statement under the receipts' opt-in, plan and cap. Needs RECEIPT_AI and BANK_STATEMENTS. Off until the portal
   * (MUT-1829) and the phone (MUT-1360) mark AI values.
   */
  STATEMENT_AI: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1319 (ADR-464): who runs the model. `anthropic` (the default): Anthropic's own API, in whatever region Anthropic
   * uses, with RECEIPT_AI_ANTHROPIC_API_KEY. `vertex`: Claude on Vertex AI in the EU (MUT-1014), with VERTEX_PROJECT.
   */
  RECEIPT_AI_PROVIDER: z.enum(['anthropic', 'vertex']).default('anthropic'),
  /**
   * MUT-1319: Anthropic's API key for RECEIPT_AI_PROVIDER=anthropic. Deployed, it comes from Secret Manager only
   * (Terraform's secret env); never in the repo or a .env file that is committed. Refusals never quote it.
   */
  RECEIPT_AI_ANTHROPIC_API_KEY: z.string().regex(/^sk-ant-[A-Za-z0-9_-]+$/, 'must be an Anthropic API key (sk-ant-…)').optional(),
  /** MUT-1014: the GCP project Vertex AI calls bill to and run in (Terraform: project_id). */
  VERTEX_PROJECT: z.string().min(1).optional(),
  /** MUT-1014: the Vertex location. `eu` is the multi-region endpoint, so processing stays in the EU; production and staging refuse anything else. */
  VERTEX_LOCATION: z.string().min(1).default('eu'),
  /** MUT-1014: the model ids (Anthropic's, which Vertex's Model Garden shares). The first read, then the one for fields it left empty. */
  RECEIPT_AI_MODEL: z.string().min(1).default('claude-haiku-5-5'),
  RECEIPT_AI_ESCALATION_MODEL: z.string().min(1).default('claude-sonnet-5-5'),
  /** MUT-1014: QA's fake model in place of Vertex (no network). Refused on production and staging. Only "true" turns it on. */
  RECEIPT_AI_FAKE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-441: the receipt-ocr service (https on Cloud Run, called with an ID token; or a local sidecar on http://localhost). */
  OCR_URL: z.string().url().refine(isHttpsOrLocalHttp, 'must be https, or http on localhost').optional(),
  /** MUT-441 (F3): the Cloud Tasks queue for reads, projects/<p>/locations/<l>/queues/<q>. Unset = reads run in this process (dev, QA). */
  READ_QUEUE: z.string().regex(/^projects\/[^/]+\/locations\/[^/]+\/queues\/[^/]+$/, 'must be projects/<project>/locations/<location>/queues/<queue>').optional(),
  /** MUT-441: this API's own origin, which read tasks POST to (<origin>/jobs/v1/receipts/read). */
  API_ORIGIN: z.string().url().refine(isHttpsOrLocalHttp, 'must be https, or http on localhost').optional(),
  /** MUT-441 (R8): the service account read tasks carry an OIDC token for (the queue's), and the sweep Scheduler's. */
  READ_INVOKER_SA: z.string().email().optional(),
  SWEEP_INVOKER_SA: z.string().email().optional(),
  /** MUT-441 (R8): the audience the read job's OIDC tokens must name. Unset = API_ORIGIN. */
  READ_OIDC_AUDIENCE: z.string().url().optional(),
  /**
   * MUT-559 (ADR-245): accountant access. Off, every accountant route answers 404, /v1/me has no `clients`, and a
   * grant opens nothing, so the server can deploy before the portal and phone screens (MUT-561..564). Only "true"
   * turns it on, as above.
   */
  ACCOUNTANT_ACCESS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1098 (ADR-387): the kill switch for co-owner invites. Off (default): every owner-invite route answers 404 and
   * the profile responses carry `ownerInvites: null`, so clients hide Invite. Terraform sets it on at release.
   */
  OWNER_INVITES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-764 (accountant channel, epic MUT-762): an operator-approved accountant creates a customer's account. Off,
   * POST /v1/accountant/customers answers 404 for everyone (the server deploys dark). Only "true" turns it on.
   */
  ACCOUNTANT_PROVISIONING: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1352 (epic MUT-1351, ADR-469): an approved accountant gives the customer a free trial at set-up. Off (the kill
   * switch), a set-up carrying `trial` is refused (422 TRIALS_OFF) and the desk offers none: today's product exactly.
   */
  ACCOUNTANT_TRIALS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1240 (epic MUT-1238, ADR-470): the support desk's person-facing routes (/v1/support/*) and `support` in /v1/me
   * features. Off (the default), those routes answer 404; the operator console's desk stays on so staff can test.
   */
  SUPPORT_DESK_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-469 (ADR-527): the welcome mail, one per account, in place of "your password is set" and "your account is
   * ready". Off (the default), those mails go as before.
   */
  WELCOME_MAIL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-469: the App Store and Google Play listings the welcome's badges link to (Terraform reads config/store-links.json). Absent = that badge is left out. */
  STORE_LINK_IOS: z.string().url().startsWith('https://').max(300).optional(),
  STORE_LINK_ANDROID: z.string().url().startsWith('https://').max(300).optional(),
  /** MUT-1589 (epic MUT-1584): `document_actions` in /v1/me features, so the portal and the phone show the issued document's new page (status line, bottom bar). Off: today's page. */
  DOCUMENT_ACTIONS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1435 (epic MUT-1400): `document_send` in /v1/me features, and POST /v1/issued-documents/{id}/send answers instead of 404. Off: no send. */
  DOCUMENT_SEND: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1436 (epic MUT-1400): sending an issued document by SMS (POST /v1/issued-documents/{id}/send with channel SMS) and
   * `document_sms` in /v1/me features. Needs DOCUMENT_SEND. Off: the SMS channel answers 404. On, SMS_PROVIDER names the transport.
   */
  DOCUMENT_SMS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1436: `log` (development: writes the text to the log), `memory` (tests and QA), `http` (the provider; production). */
  SMS_PROVIDER: z.enum(['log', 'memory', 'http']).default('log'),
  /** MUT-1436: the provider's send endpoint (SMS_PROVIDER=http). */
  SMS_PROVIDER_URL: z.string().url().refine(isHttpsOrLocalHttp, 'must be https (plain http only for localhost or 127.0.0.1)').optional(),
  /** MUT-1436: the provider's API key. Secret Manager only, never the repo or a .env. */
  SMS_PROVIDER_API_KEY: z.string().min(8).optional(),
  /** MUT-1436: verifies the provider's delivery receipts (POST /v1/sms/dlr, x-sms-signature). Secret Manager only. */
  SMS_DLR_SECRET: z.string().min(16).optional(),
  /** MUT-1436: the registered alphanumeric sender id (3 to 11 characters, a letter among them). */
  SMS_SENDER_ID: z.string().regex(/^(?=.*[A-Za-z])[A-Za-z0-9]{3,11}$/, 'must be 3 to 11 letters and digits, with a letter').default('MTB3A'),
  /** MUT-1489 (epic MUT-1402): To review, one list and one count over every intake source (`/v1/review*`), and `review_inbox` in /v1/me features. Off: the routes answer 404 before auth and clients keep today's views. */
  REVIEW_INBOX: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1391 (epic MUT-432, ADR-746): the MCP tools send_for_review and list_reviews, what they send in To review, its push, and
   * `agent_reviews` in /v1/me features. Works only where statements are on (BANK_STATEMENTS); shown in To review (REVIEW_INBOX).
   */
  AGENT_REVIEWS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1511 (epic MUT-1238, security review H2): the desk's intake caps (support/limits.ts). New threads per person (by
   * account, or by verified address for mail), P1 operator alerts per requester, mail per verified sender, mail from
   * unverified senders for the whole desk, and acknowledgements for the whole desk.
   */
  SUPPORT_THREADS_PER_PERSON_PER_HOUR: z.coerce.number().int().min(1).max(100).default(5),
  SUPPORT_THREADS_PER_PERSON_PER_DAY: z.coerce.number().int().min(1).max(500).default(20),
  SUPPORT_P1_ALERTS_PER_REQUESTER_PER_HOUR: z.coerce.number().int().min(1).max(20).default(1),
  SUPPORT_MAIL_PER_SENDER_PER_HOUR: z.coerce.number().int().min(1).max(100).default(10),
  SUPPORT_UNVERIFIED_MAIL_PER_HOUR: z.coerce.number().int().min(1).max(1000).default(30),
  SUPPORT_ACKS_PER_HOUR: z.coerce.number().int().min(1).max(1000).default(100),
  /**
   * MUT-1456 (epic MUT-1404, ADR-475): projects replace matters for the clients. On, /v1/me names `projects_v2` in
   * features (the portal and the phone switch together). Off (the default): projects act exactly as before. Expense
   * groups stay, as events beside projects, either way (MUT-2470). Turn it on only with the portal (MUT-1457, MUT-2472)
   * and the phone (MUT-1458, MUT-2473) (docs/operations/before-release.md).
   */
  PROJECTS_V2: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1563 (epic MUT-1561, ADR-747): the accountant's questions about one record. On (with ACCOUNTANT_MESSAGES), /v1/me
   * names `document_inquiries`, the inquiry routes answer and list rows carry `openInquiry`. Off (the default): 404.
   */
  DOCUMENT_INQUIRIES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1606 (plan mut-1580-1578, ADR-488): the business's details. On, /v1/me names `business_details`, a profile takes
   * and returns `customersPayByTransfer` (and a new one its printed `transferAccount`), and bank accounts take and return
   * their transfer details and the print mark. Off (the default): those fields are refused (422 FEATURE_OFF) and absent.
   */
  BUSINESS_DETAILS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1853 (epic MUT-1401, ADR-541): tax details are required. On, /v1/me names `tax_details_required`; a business
   * customer is created (or switched to Business) only with its number, and gets a tax invoice, invoice-receipt or credit
   * note only with it; a business profile issues only once its tax identity is complete; a bookkeeper may remind the
   * owners. Off (the default): none of it. Turn on only after the phone build with MUT-1857/1858 is live (before-release.md).
   */
  TAX_DETAILS_REQUIRED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1988 (epic MUT-1986, ADR-562): the phone's Expenses and Income section tools. On, /v1/me names `section_tools`
   * and the apps show the search, the filters and the section's own Add tiles. Off (the default): the apps keep their
   * pages as they were. The list filters themselves (`q`, `paidWith`, `amountMin`, `count=only`) are always available.
   */
  SECTION_TOOLS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2035 (BUSINESS_TERMS, epic MUT-2025, ADR-567): business profiles read the amount state as To collect / Collected / To pay / Paid
   * (glossary S6, S8). On, /v1/me names `business_terms` and the portal and the phone switch together. Off (the default):
   * every profile keeps today's words. Personal profiles keep them either way (MUT-2031).
   */
  BUSINESS_TERMS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2305 / MUT-1956 (CUSTOMER_FIRST_STRICT, ADR-712): the S4 refusal. On, an issue of a receipt (or an invoice-receipt from a Received) with
   * neither a customerId nor skipCustomer (and no appliesToDocumentId) is 422 VALIDATION_FAILED, reason CUSTOMER_OR_SKIP_REQUIRED. Off (the default,
   * and production until the phone min-build floors reach 50): that bare request issues as in api-v0.37.0. The portal and the phone always send a customer or Skip.
   */
  CUSTOMER_FIRST_STRICT: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1322 (WITHHOLDING_TAX, ADR-705, phone 0.14.0 gate): withholding tax (ניכוי במקור) on a payment or receipt: the control on Record payment
   * and issue, and the withholding report. On, /v1/me names `withholding_tax` and the portal and the phone show them; `withholding` input is
   * accepted. Off (the default): both clients hide them (a missing name reads as off) and a request that carries `withholding` answers 422
   * VALIDATION_FAILED (details.reason WITHHOLDING_UNAVAILABLE, field `withholding`). Reading what was already recorded is never gated.
   */
  WITHHOLDING_TAX: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2043 (BUSINESS_HOME, epic MUT-2041, ADR-630): the phone's business Home. On, /v1/me names `business_home` and
   * GET /v1/profiles/{profileId}/home answers; off (the default), that route is 404 and the apps keep today's bar.
   */
  BUSINESS_HOME: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2151 (ISSUE_FIRST, epic MUT-2132, ADR-637): Issue document leads wherever income is added, on the type suggested for the client.
   * On, /v1/me names `issue_first` and the portal and the phone switch together; GET /v1/issuing/type-suggestion answers either way
   * (read-only). Off (the default): the apps keep today's entry points. No migration.
   */
  ISSUE_FIRST: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1962 (MUT-1949, ADR-554): one business identity. On, /v1/me names `one_business_identity`; Business details own
   * the legal name, business type and printed number, the profile owns its address (`PATCH /v1/profiles` takes it), and
   * the issuer details hold a copy the server writes in the owner's transaction; `PUT /v1/issuer` writes through to the
   * owners; the setup read carries `identity`. Off (the default): none of it. Needs CLIENT_IDENTITY.
   */
  ONE_BUSINESS_IDENTITY: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1443 (epic MUT-1401, ADR-493): cheques received and paid with (`/v1/cheques*`, `/v1/cheque-bundles`, the `cheque`
   * field on money writes and the issue request's payment line, `cheques` in /v1/me features). Off (the default): the
   * routes answer 404 before authentication and the `cheque` field is refused (422 FEATURE_OFF).
   */
  CHEQUES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1483 (AC 2): the direction thresholds of a cheque that arrives by email (cheques/read/direction.ts). A match score
   * at or above ISSUED is the profile's own cheque (Out); under RECEIVED it is somebody else's (In); between, unsorted.
   * Data, not code: the bench run on the accountant's samples sets the defaults (ADR-526).
   */
  CHEQUE_DIRECTION_ISSUED: z.coerce.number().min(0).max(1).default(0.8),
  CHEQUE_DIRECTION_RECEIVED: z.coerce.number().min(0).max(1).default(0.4),
  /**
   * MUT-1800 (epic MUT-1402, ADR-529): supplier credits (`/v1/supplier-credits*`, `credits`/`creditLeft` on a bill's and
   * an expense's detail, `supplier_credits` in /v1/me features). Off (the default): the routes answer 404 before
   * authentication and the detail fields are absent. A bill's `credited` and net `outstanding` read the same either way.
   */
  SUPPLIER_CREDITS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1164 (epic MUT-1162): the accounting-software export: a business profile's card map (`/v1/profiles/{profileId}/accounting-export/*`).
   * Off (the default): every one of its routes answers 404 before authentication.
   */
  ACCOUNTING_EXPORT: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1750 (ADR-518): apps that joined after Malafat and Mthool (Sondok) may be connected. Off: 404 wherever one is named. */
  PARTNER_APPS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2505 / MUT-2506: the business setup routes (/partner/v1/{provider}/profiles/{profileId}/setup…). Off: 404. */
  BUSINESS_SETUP: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1783 (ADR-519 d7): the partner outbox is sent to the apps' registered addresses, every minute. Off: nothing is registered or sent; the feed keeps every event. */
  PARTNER_WEBHOOKS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1751 (ADR-519): GET /v1/entitlements, and the partner read's version and items. Off: 404, and the partner read answers as before it. */
  ENTITLEMENTS_API: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1176: a partner app's devices (Sondok's points of sale) pair to a profile and issue. Off: their routes answer 404 and no device token works. Needs PARTNER_APPS. */
  ISSUING_DEVICES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1176: the origins whose pages may call /v1/issuing-device/* (Sondok's web app), comma-separated. Empty: none (a native app needs none). */
  ISSUING_DEVICE_ORIGINS: z.string().default('').transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean)).pipe(z.array(z.string().regex(/^https?:\/\/[^/\s]+$/, 'an origin, with no path'))),
  /** MUT-1280 (epic MUT-1277): the general ledger. Off: no books open and every ledger route answers 404. */
  GENERAL_LEDGER: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1283 (Basel, 2026-12-15: the operator first, then the accountant): whether a client's accountant may open the books
   * from the desk. Off: only the operator does (`npm run gl:replay`). Does nothing without GENERAL_LEDGER.
   */
  GENERAL_LEDGER_ACCOUNTANT_OPEN: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1795 (epic MUT-1402, ADR-635): the VAT at risk on expenses still needing a receipt (GET /v1/expenses/vat-at-risk)
   * and Books check R17. Off (the default): the route answers 404 FEATURE_OFF and R17 never runs. On with the portal and
   * phone tickets (MUT-1796, MUT-1797).
   */
  VAT_AT_RISK_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1804 (epic MUT-1402, ADR-636): Books check R18–R21 (statements against expenses and cheques) and the scoped run
   * on filing to To review (`findings` on its items). Off (the default) until Basel has read a month of dry-run counts
   * (D2 (5)); R13 (cheque with no photo) runs either way.
   */
  BOOKS_RECONCILE_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1975 (ADR-627): quotes (הצעת מחיר): the QUOTE document type, its convert and `quotes` in /v1/me features. Off
   * (the default, D-B5: until the phone build that knows quotes is in the stores): issuing or converting a quote is 422
   * FEATURE_OFF and the rules read hides it. Quotes already issued stay readable.
   */
  QUOTES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2152 (epic MUT-2132, ADR-637): each document's next steps and its chain of linked documents (`nextSteps` and
   * `chain` on GET /v1/issued-documents/{id} and with `include=flow` on the list, `dealerTypes[].nextSteps` on the rules,
   * `document_flow` in /v1/me features). Off (the default) until the accountant has reviewed the flow map
   * (`.claude/designs/mut-2132/flow-map.md`): the fields are absent.
   */
  DOCUMENT_FLOW: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2419 (ADR-785): businesses whose confirmed billing country has no layer issue quotes, invoices, receipts and credit
   * notes under the core rules. Off (the default) until the portal's screens for it (MUT-2420) are out: they are refused
   * 422 JURISDICTION_NOT_LIVE, as before. Israeli businesses are not affected either way.
   */
  CORE_INVOICING: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2420 (ADR-785): the last day (YYYY-MM-DD, UTC) an existing business works without confirmed billing details; after
   * it that business is read-only until its owner confirms them. Empty (the default) = no deadline. Set it only once the
   * phone can confirm them too (MUT-907).
   */
  BILLING_DETAILS_DUE: z
    .string()
    .refine((v) => v === '' || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v)), 'a real YYYY-MM-DD date, or empty')
    .default('')
    .transform((v) => (v === '' ? null : new Date(v))),
  /**
   * MUT-2143 (epic MUT-2133, ADR-639): the delivery note (תעודת משלוח, code 200): the DELIVERY_NOTE type in the rules and
   * the issue route, the document-type switches in GET/PATCH /v1/issuing/settings, `delivery_notes` in /v1/me features.
   * Off (the default) until a phone release that knows the type is in the stores (the quotes precedent): the type is
   * absent from the rules, issuing one is 422 FEATURE_OFF, and the settings carry no switches.
   */
  DELIVERY_NOTES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2177 / MUT-2176 (LINKED_PAPERS, epic MUT-2175, ADR-643): papers from outside MTB3A linked into a document's story
   * (`linked[]` on a bill and an expense, `papers[]` on an issued document, the link routes, `linked_papers` in /v1/me
   * features). Off (the default): the fields are absent and the link routes answer 404.
   */
  LINKED_PAPERS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2136 (epic MUT-1402, ADR-648): `category_setup` in /v1/me features and the Get started `categories` step, so the
   * portal and the phone turn on the grouped picker and the categories review together. The category routes and fields
   * are additive and always on.
   */
  CATEGORY_SETUP: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2007 (epic MUT-2005): saved items for document lines: the per-profile list, its routes and filling a line. Off (the default): `saved_items` is absent from /v1/me and its routes answer 404. */
  /** MUT-1515 (epic MUT-1513, ADR-743): budgets for everyone; off = only people with the `budget` grant. */
  BUDGET: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2540 (epic MUT-2445): the portal's new navigation, the sidebar and its places, for everyone; off = only people with the `portal_nav` grant. */
  PORTAL_NAV: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2510 (epic MUT-2509, ADR-759): the phone's two bars that stay on every main page. On, /v1/me names `phone_nav`; the phone uses it only
   * together with `one_profile` and `business_home`. Off (the default): every answer as before. A flag only: no route, no
   * migration; turn on only with the phone build that has the whole epic.
   */
  PHONE_NAV: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),

  /**
   * MUT-2525 (epic MUT-2509, ADR-767): approval notices. On, approvers are told what waits and the sender the decision (push
   * and bell), GET /v1/firm/approvers answers and /v1/me names `approval_notices`. Off until the texts are approved.
   */
  APPROVAL_NOTICES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2687 (epic MUT-1840, ADR-801): a client's owners see an accountant's document requests in MTB3A and sign there: the
   * routes, push, bell, Home and Waiting for you. Off until the phone build that opens them is out.
   */
  CLIENT_ANSWERS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1851: whose clients CLIENT_ANSWERS is for: accountants' offices by organization id, separated by commas, or `all`.
   * Unset or empty = nobody, also with CLIENT_ANSWERS on.
   */
  CLIENT_ANSWERS_OFFICES: z
    .string()
    .default('')
    .transform((v) => (v.trim() === 'all' ? ('all' as const) : v.split(',').map((id) => id.trim().toLowerCase()).filter(Boolean)))
    .pipe(z.union([z.literal('all'), z.array(z.string().uuid('an office’s organization id, or `all` alone'))])),
  SAVED_ITEMS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2006 (epic MUT-2005): customer reminders: a draft with the overdue items and the statement link, and a record of the send. Off (the default): `customer_reminders` is absent from /v1/me and its routes answer 404. */
  CUSTOMER_REMINDERS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2012: standard business papers with expiry reminders and share links (the business paper routes, the daily sweep). Off (the default): its routes answer 404 and /v1/me never names `business_papers`. */
  BUSINESS_PAPERS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2400: the in-memory stand-in for Makhzan's list of custom document types (development and QA only, refused in production and staging) where MAKHZAN_URL is not set. Unset = no custom types without Makhzan. */
  DOCUMENT_TYPES_STAND_IN: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2398 (ADR-774): Makhzan, where an accountant's office asks its clients for documents. The API's own address (not
   * the public pages', which serve no app), this server's whole key there (`mtb3a.<secret>`), and the secret its webhooks
   * are signed with. All three = on; none = the document request routes answer 404 and the webhook 503.
   */
  MAKHZAN_URL: z.string().url().optional(),
  MAKHZAN_SERVICE_KEY: z.string().regex(/^mtb3a\.\S{8,}$/, 'must be the whole key, mtb3a.<secret>').optional(),
  MAKHZAN_WEBHOOK_SECRET: z.string().min(16).optional(),
  /** MUT-2591: where Makhzan's own pages are. The way to a bigger plan is offered only when it is an address there. */
  MAKHZAN_PAGES_URL: z.string().url().default('https://makhzan.brmajiyat.com'),
  /** MUT-2010: a customer accepts a quote on its public link (the quote link routes, `acceptance` on quotes); needs QUOTES on. Off (the default): its routes answer 404 and /v1/me never names `quote_accept`. */
  QUOTE_ACCEPT: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2008: documents repeated on a schedule (the repeat routes, REPEAT items in To issue, fromRepeat on the issue). Off (the default): its routes answer 404 and /v1/me never names `repeat_documents`. */
  REPEAT_DOCUMENTS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2009 (epic MUT-2005) (CONTACT_IMPORT): importing customers and suppliers from a CSV or Excel file: the /v1/contact-imports routes and `contact_import` in /v1/me features. */
  CONTACT_IMPORT: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2211 (epic MUT-2005) (LIST_EXPORT): exporting a list as CSV or Excel: the /v1/list-exports routes and `list_export` in /v1/me features. */
  LIST_EXPORT: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2017 (ISSUED_IQR, ADR-673): a newly issued document's PDF carries an iQR. Off (the default) for the MUT-2005 ship: dark, `true` turns it on for everyone, the operator's `issued_iqr` grant for one person. */
  ISSUED_IQR: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2018 (epic MUT-2005): read an iQR (a JSON QR) on a received receipt to fill the expense. Off (the default): only the TLV QR is read, except on profiles whose owner holds the operator's `iqr_reader` grant. */
  IQR_READER: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2274 (epic MUT-2005): ways to pay on the customer's statement link. Off (the default): `how_to_pay` is in /v1/me only for a person with the operator's `how_to_pay` grant, the routes answer 404 for everyone else, and the public statement page carries no `pay`. */
  HOW_TO_PAY: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  // MUT-2257 (epic MUT-2250, ADR-661): the accountant review desk for every reviewer. Off, only for a person holding the `review_desk` grant (given with the reviewer role).
  REVIEW_DESK: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2322 (epic MUT-2321): Collections (sequences, steps through Remind, the contact log, the daily run). Off (the
   * default): `collections` is absent from /v1/me, its routes and the job answer 404, Home shows no step. An environment
   * flag only (never a per-person grant). Production refuses it while a country's collection rules are not reviewed and approved
   * (MUT-2326, `reviewed.on` in the pack); dev, test, staging and QA may turn it on.
   */
  COLLECTIONS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2314 (epic MUT-2310, ADR-726): the phone keeps one app-wide current profile (switched on the Account page, shown
   * as a top-bar tag). On, /v1/me names `one_profile`. Off (the default): the phone keeps ADR-487's per-page profiles.
   * No route, no migration; turn on only with the phone build that has MUT-2313.
   */
  ONE_PROFILE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2449 (epic MUT-2445, ADR-750): the built-in Personal profile is You, the person. On, /v1/me names `personal_you`
   * and which profile is You (`you.profileId`), and a new accountant grant on You is refused (409 PERSONAL_PROFILE); one
   * given before stays. Off (the default): every answer as before. No record moves and no migration; turn on only with the
   * phone build that has MUT-2450.
   */
  PERSONAL_YOU: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2456 (epic MUT-2446, ADR-750): a person's goals and the money they set aside, on their own You only. Off (the
   * default): `savings_goals` is absent from /v1/me and the routes answer 404. Needs migrations mut2456 and mut2458.
   * On only with the phone build that has MUT-2457 and MUT-2458.
   */
  SAVINGS_GOALS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2462 (epic MUT-2447, ADR-777): Your year, on a person's own You: what is regular and the next 12 months. Off (the
   * default): `your_year` is absent from /v1/me and the routes answer 404. Needs migration mut2462.
   */
  YOUR_YEAR: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2622 (epic MUT-2445, ADR-796): personal money in on a person's own You: its kind and payer, a payslip, and the
   * monthly answer for a regular amount. Off (the default): `money_in` is absent from /v1/me and none of it is accepted.
   * Needs migration mut2622.
   */
  MONEY_IN: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2452 (epic MUT-2445, ADR-750 d5): Pay yourself: what a sole trader takes from their business, income on their You.
   * Off (the default): `own_withdrawals` is absent from /v1/me, the routes answer 404, and no total or budget reads one.
   * Needs migration mut2452. The business type it asks for is given in Business details, so it wants CLIENT_IDENTITY.
   */
  OWN_WITHDRAWALS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1662 (epic MUT-1401, ADR-537): Won't be paid (`/v1/receivables/{id}/write-off`, `undo-write-off`, `written-off`, the
   * Books check's R14, `write_off` in /v1/me features). On (the default); `false` makes the routes answer 404 before
   * authentication and removes the feature from /v1/me, so the portal and the phone hide every write-off surface.
   */
  WRITE_OFF: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  /**
   * MUT-1481 (epic MUT-1401, ADR-534): a receipt or invoice-receipt paid in several lines (`payments[]`, a cheque bundle's
   * receipt), `payment_lines` in /v1/me features. Off (the default): one line only (422 PAYMENT_LINES_OFF beyond it).
   */
  PAYMENT_LINES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1244 (ADR-471): AI drafts of support replies for staff (POST /v1/operator/support/threads/{id}/draft). Off (the
   * default) = 404. On, it calls Claude through the receipt reader's provider settings (RECEIPT_AI_PROVIDER with
   * RECEIPT_AI_ANTHROPIC_API_KEY, or VERTEX_PROJECT), independent of RECEIPT_AI itself.
   */
  SUPPORT_AI_DRAFTS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1512: why sending a person's support messages to the model is allowed. `policy` = the published privacy policy
   * covers support messages and Anthropic; `consent` = drafts only for requesters who agreed to AI processing. Empty =
   * neither is in place, so SUPPORT_AI_DRAFTS_ENABLED=true is refused at startup.
   */
  SUPPORT_AI_DRAFTS_PRIVACY_BASIS: z.enum(['', 'policy', 'consent']).default(''),
  /** MUT-1244: the model that writes support drafts. Sonnet: refusal correctness matters more than the cents. */
  SUPPORT_AI_MODEL: z.string().min(1).default('claude-sonnet-5-5'),
  /** MUT-1352: the pilot window's end, read as 00:00 Asia/Jerusalem. Before it a trial is Business 1–60 days; from it a chosen plan, 1–30. */
  ACCOUNTANT_TRIAL_PILOT_ENDS_AT: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), 'a real YYYY-MM-DD date')
    .default('2027-02-01'),
  /** MUT-1352: the cohort a pilot-phase trial's grant carries (a lowercase slug, billing/pilot.ts), so the pilot views and mails apply. */
  ACCOUNTANT_TRIAL_COHORT: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/).default('accountant'),
  /**
   * MUT-580 (epic MUT-579, ADR-374): the accountant partner program. Off, every partner route answers 404, GET
   * /v1/join/{code} answers {valid:false} and nothing is attributed (the server deploys dark). Only "true" turns it on.
   */
  PARTNER_PROGRAM: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-580 (Basel D-1 = A, 2026-12-02): a customer a partner creates (MUT-762) is his referral. Only "false" turns it off. */
  PARTNER_ATTRIBUTE_PROVISIONED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  /** MUT-580 (D-1 = A): a pilot tester whose grant names a partner (MUT-751) is his referral. Only "false" turns it off. */
  PARTNER_ATTRIBUTE_PILOT: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  /**
   * MUT-1072 (epic MUT-1067): receipts by email. Off, every /v1/receipt-email route answers 404 (the server deploys
   * dark). On, a person needs the operator's `email_receipts` grant (launch stage 2) unless EMAIL_RECEIPTS_ALL_PAID
   * (stage 3) opens it to every account; adding an address still needs a paid plan. Only "true" turns either on.
   */
  EMAIL_RECEIPTS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  EMAIL_RECEIPTS_ALL_PAID: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1088: Gmail automatic forwards (a filter, or "forward a copy") file as AUTO under EMAIL_RECEIPTS. On by default;
   * only "false" turns it off (the kill switch while the first live Gmail filter sample is checked, spike §7 sample 7).
   */
  EMAIL_RECEIPTS_AUTO_FORWARD: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  /**
   * MUT-1073 (ADR-390): the Cloudflare Email Worker's shared secret (Secret Manager mutaba3a-api-inbound-hmac-secret,
   * the same value as the Worker's INBOUND_HMAC_SECRET binding). Absent: POST /v1/email/inbound answers 503.
   */
  INBOUND_HMAC_SECRET: z.string().min(32, 'at least 32 characters').optional(),
  /** MUT-782 (ADR-343): VAT period reminders and "all receipts sent". Off: every route and the daily job answer 404. */
  VAT_PERIOD_REMINDERS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1323: the detailed VAT report (PCN874) as a period download. Off: the type is refused and never offered. On in production only after the Tax Authority's checker accepts the fixture (AC6). */
  VAT_DETAILED_REPORT: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-980 (epic MUT-977): accountant messages (templates, preview; sends from MUT-981). Off: every route answers 404. */
  ACCOUNTANT_MESSAGES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1711 (MUT-1427 S1, ADR-508): was the switch for accountant-client conversations. MUT-1715: read nowhere (the
   * conversations are on with ACCOUNTANT_MESSAGES); still parsed so the deployed Terraform variable stays valid until
   * MUT-1997 removes both.
   */
  ACCOUNTANT_THREADS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1547 (ADR-512, epic MUT-1368): an accountant's client records and numbering ranges belong to their office (their
   * Business profile). Off: read by the accountant exactly as before (both keys are written either way).
   */
  ACCOUNTANT_OFFICE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1725 (ADR-512 d5, epic MUT-1368): an office whose grant can write records and amends in a client's books
   * through the profile routes (an allowlist of areas). Off: an accountant only reads, exactly as before.
   */
  ACCOUNTANT_WRITE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2001 (MUT-1425 R1, ADR-626): an approved accountant asks any address to share profiles; the person accepts per
   * profile; the desk's Invites list. Ships dark: only "true" turns it on. Off: every request route 404 and Add client
   * answers `exists` as before.
   */
  ACCOUNTANT_REQUESTS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2001: an accepted request's note becomes the first message of the pair's conversation (with ACCOUNTANT_THREADS). */
  ACCOUNTANT_REQUEST_NOTE_TO_THREAD: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  /**
   * MUT-1727 (epic MUT-1368, ADR-512): an accountant office bills its clients' fees and one-off services as owed income
   * on its own books (needs ACCOUNTANT_OFFICE). Ships dark: only "true" turns it on. Off: every client-fee route 404.
   */
  CLIENT_FEES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1060 (epic MUT-1055, ADR-432): the books check (its report routes, `booksCheck` in /v1/me, `checks` on receipts).
   * Ships dark: only "true" turns it on. Off: every books-check route answers 404.
   */
  BOOKS_CHECK: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1064 (epic MUT-1055): the website's Books check block. The landing reads `booksCheck` from GET /v1/self-service,
   * which is BOOKS_CHECK with this on; so the feature can run for the testers while the website says nothing about it.
   * Turned on only when the books check is open to everyone. Only "true" turns it on.
   */
  /** MUT-1422 (epic MUT-1402): R10 ("How was it paid?" left open) looks at expenses entered on or after this day (YYYY-MM-DD), set to the release that shipped MUT-1420 so old rows don't flood the report. Unset = R10 is off. */
  BOOKS_CHECK_PAID_WITH_SINCE: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  BOOKS_CHECK_PUBLIC: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-992 (epic MUT-989, ADR-395): payroll (employees, their documents). Off: every payroll route answers 404. */
  PAYROLL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2431 (epic MUT-1747, ADR-780): an HR app files approved months of hours to the accountant's office, under payroll.
   * Off until the accountant can see them (MUT-2576); refused without PAYROLL. Off: the routes answer 404 and nothing is told.
   */
  PAYROLL_HOURS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1901 (epic MUT-1884, ADR "Electronic Form 101"): employees fill and sign Form 101 in MTB3A, under payroll. Off
   * until the Tax Authority lists the system and the data-protection review is done; refused without PAYROLL. Off:
   * every Form 101 route answers 404 and /v1/me never names `form_101`. Only "true" turns it on.
   */
  FORM_101: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1903 (ADR-546 d6): how the employer signs an accepted Form 101. `upload` (default): with their own approved
   * certificate, the server verifying the file; `inApp`: MTB3A's issuing certificate on their behalf, which needs
   * FORM_101_SIGNER_A (off until the Tax Authority confirms it). One per deployment.
   */
  FORM_101_SIGNER: z.enum(['upload', 'inApp']).default('upload'),
  FORM_101_SIGNER_A: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1903: PEM bundle of the Israeli licensed certification authorities an uploaded signature must chain to (U). */
  FORM_101_TRUST_ANCHORS: z.string().optional(),
  /** MUT-1406 (epic MUT-1400, ADR-474): a business profile's tax identity. Off: its routes answer 404 and /v1/me says nothing of it. */
  CLIENT_IDENTITY: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-603 (epic MUT-601, plan TD-11): the phone and portal reminders. Read by the apps from period-status
   * `reminderDefaults.flags.reminders`; off (the default, until the privacy policy MUT-616 is approved) the apps plan none.
   * The routes stay on either way (they only store answers and preferences).
   */
  REMINDERS_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-603: the slot a phone starts on before it has learned one; tuned here without an app release. */
  REMINDER_DEFAULT_SLOT: z.enum(['morning', 'afternoon', 'evening']).default('morning'),
  /** MUT-603 (Basel, MUT-601): system reminders per person, at most this many a day and a week. */
  REMINDER_CAP_PER_DAY: z.coerce.number().int().min(0).max(3).default(1),
  REMINDER_CAP_PER_WEEK: z.coerce.number().int().min(0).max(7).default(2),
  /**
   * MUT-1224 (epic MUT-1222, ADR-441/442): the moments engine. Off (the default): GET /v1/me/moments/next answers what
   * today's rules would (the one feature prompt), the ledger is still written, and /v1/me does not name `moments` in
   * features, so clients keep their own gates. On: the arbiter chooses, the budget below holds, and legacy
   * GET /v1/me/prompts/next honours it.
   */
  MOMENTS_ENGINE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1224 (Basel 2026-12-04): interrupting in-app moments per person, rolling 7 days and per 24 hours. */
  MOMENTS_INAPP_PER_WEEK: z.coerce.number().int().min(0).max(14).default(2),
  MOMENTS_INAPP_PER_DAY: z.coerce.number().int().min(0).max(3).default(1),
  /** MUT-1224 (Basel 2026-12-04): pushes per person, rolling 7 days and per 24 hours. With MOMENTS_ENGINE these replace REMINDER_CAP_PER_*. */
  MOMENTS_PUSH_PER_WEEK: z.coerce.number().int().min(0).max(14).default(3),
  MOMENTS_PUSH_PER_DAY: z.coerce.number().int().min(0).max(3).default(1),
  /** MUT-1247 (Basel 2026-12-04): accountant messages spend from the budget (they are never blocked by it). */
  MOMENTS_ACCOUNTANT_SPENDS: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  /** MUT-1224 (Basel 2026-12-04): tips per Tips level: More 2 a week, Normal 1 a week, Fewer 1 every 14 days (Off is none). */
  MOMENTS_TIPS_MORE_PER_WEEK: z.coerce.number().int().min(0).max(7).default(2),
  MOMENTS_TIPS_NORMAL_PER_WEEK: z.coerce.number().int().min(0).max(7).default(1),
  MOMENTS_TIPS_FEWER_EVERY_DAYS: z.coerce.number().int().min(7).max(60).default(14),
  /**
   * MUT-1229: the feature ladder's order and prerequisites, replacing the catalog's without an app release. JSON:
   * `{"order":["tip.portal","tip.scan"],"rungs":{"tip.scan":{"after":["entries>=8"],"usedWhen":"scan"}}}` (`moments/ladder.ts`).
   * Bad JSON, an unknown rung or a bad prerequisite is logged and ignored: the catalog's ladder stays.
   */
  MOMENTS_LADDER_OVERRIDE: z.string().optional(),
  /**
   * MUT-1232 (ADR-444): the holdout. This share of people (0..50, default 10) is never shown a discovery moment, so the
   * operator can compare goal rates; the bucket is a hash of the person and the salt, nothing is stored. Changing the
   * salt re-draws everyone: set it once and leave it. 0 turns the holdout off.
   */
  MOMENTS_HOLDOUT_PCT: z.coerce.number().int().min(0).max(50).default(DEFAULT_HOLDOUT_PCT),
  MOMENTS_HOLDOUT_SALT: z.string().min(8).max(128).default(DEFAULT_HOLDOUT_SALT),
  /**
   * MUT-1230 (epic MUT-1222, ADR-445): learn each person's rhythm and adapt their moments budget. Off (the default, until MUT-1234's
   * privacy text is approved): the nightly job does nothing, no profile is read, the multiplier is 1. On, and only with
   * MOMENTS_ENGINE: the budget multiplier (0.5..1.5) and the month-end rhythm apply. Signals are account activity and the ledger,
   * never analytics.
   */
  MOMENTS_LEARNING: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1233 (epic MUT-1222): the monthly product-news email. Off (the default, until MUT-1234's privacy text is approved): Send
   * (Operator › Product news, or POST /jobs/v1/product-news/send) sends nothing. The Product news mail row and its unsubscribe
   * work either way. Nothing schedules it: an operator presses Send for a month Basel approved.
   */
  PRODUCT_NEWS_MAIL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2052 (epic MUT-2048, ADR-745): campaign mail (product news, the weekly guide) carries tagged links, and its sends,
   * clicks and conversions are recorded for 13 months. Off (the default, until Basel approves the privacy policy's line):
   * links are plain and nothing is recorded.
   */
  MAIL_LINK_TRACKING: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2053 (epic MUT-2048, ADR-745): the Sunday mail that teaches one feature the person does not use yet. Off (the
   * default): it mails nobody, and /v1/me/mail-prefs answers `weeklyGuide: null`, so no app shows its switch. On it also
   * needs the approved order (`WEEKLY_GUIDE_APPROVED`, MUT-2055) and the privacy policy naming the mail.
   */
  WEEKLY_GUIDE_MAIL: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-1233: Hebrew readers get the Hebrew issue text only while this is on (the server's copy of the portal's Hebrew flag); off, they get English. MUT-2053: the weekly guide reads it too. */
  PRODUCT_NEWS_HEBREW: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1614 (epic MUT-1611): issued-document PDFs in the second look (direction B, colour band: the accent, the
   * signature area, the footer band). Read at render time, so every copy, old documents included, prints in whichever
   * look is on. Off (default): the first look, black or blue ink. Removed one release after it is turned on.
   */
  DOCUMENT_LOOK_V2: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2298 (epic MUT-2105, ADR-700): the business profile's page layout is editable (PUT /v1/business-brand `pageLayout`) and `page_layout` is in /v1/me. Needs DOCUMENT_LOOK_V2. Off (the default): a body with `pageLayout` is 422 PAGE_LAYOUT_OFF. */
  PAGE_LAYOUT: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1002 (ADR-385): the opt-in daily check-in. Off (the default, until MUT-616's privacy text is approved): the
   * sweep answers 404 and period-status says `flags.dailyCheckin: false`, so the apps don't offer it.
   */
  DAILY_CHECKIN_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-780 (ADR-350): phone push through Firebase Cloud Messaging. `FCM_PROJECT_ID` turns it on; unset = push is dark
   * (POST /v1/push-devices answers 404, the sweep sends no push). Sending uses the runtime's own identity (Cloud Run's
   * service account, granted `roles/firebasecloudmessaging.admin` on the Firebase project); `FCM_SERVICE_ACCOUNT_JSON`
   * (Secret Manager, or a local file's contents) is the fallback for local runs and needs the project id.
   */
  FCM_PROJECT_ID: z.string().min(1).optional(),
  FCM_SERVICE_ACCOUNT_JSON: z.string().min(2).optional(),
  /**
   * MUT-593 (ADR-254 D10): Malafat acting as each person with a delegated token. Off, the token endpoint refuses a
   * confidential client, every delegated token answers 401, and Connected apps and the operator's per-firm switch
   * answer 404, so the server deploys dark. Only "true" turns it on; dev and the QA live API do.
   */
  MALAFAT_DELEGATION: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-718 (ADR-367 d5): Malafat's firm-wide key may no longer write money (scope payments:write) on a firm whose
   * members it syncs; it writes as the person (delegated token) so the role table applies. Off by default: Malafat
   * moves first (MAL-1604), then this turns on. Reads through the key are never affected.
   */
  MALAFAT_REFUSE_KEY_MONEY_WRITES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-596 (local QA): a confidential client's JWKS and redirect URIs may be plain http on a loopback or *.lvh.me
   * host, so the Malafat QA stub can stand in for Malafat. Refused on production and staging.
   */
  OAUTH_CLIENT_LOCAL_HTTP: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-595 (ADR-254 D1): Sign in with Malafat. Off, its routes answer 404 and the doors say so. Only "true" turns it
   * on; Malafat's side must list this server's callback in MTB3A_SIGN_IN_REDIRECT_URIS (MAL-1539).
   */
  MALAFAT_SIGN_IN: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2598: a new account is made only through Barmajiyat. On: POST /v1/signups answers 404, the phone's code sign-up
   * is closed, links and codes already mailed make nothing, and invitations, never-claimed accounts and Sign in with
   * Malafat make no password account. POST /v1/auth/identity/signup still follows SELF_SIGNUP_ENABLED, and accounts
   * that already sign in are not touched. Needs IDENTITY_PROJECT_ID.
   */
  SIGNUP_BARMAJIYAT_ONLY: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * Basel, 2026-12-30: nobody uses MTB3A without a Barmajiyat account, people who already have an MTB3A account included.
   * On: a signed-in person with no linked Barmajiyat account gets 403 BARMAJIYAT_LINK_REQUIRED on everything but who they
   * are, linking, signing out, closing the account and downloading their records. The portal and connected agents follow
   * it at once; phones only from the build given per platform (unset = no phone is asked). Needs IDENTITY_PROJECT_ID.
   */
  BARMAJIYAT_REQUIRED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  BARMAJIYAT_REQUIRED_IOS_FROM_BUILD: z.coerce.number().int().positive().optional(),
  BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD: z.coerce.number().int().positive().optional(),
  /** BAR-38 (ADR-541): the Barmajiyat Identity project whose ID tokens are accepted (`barmajiyat-identity`). Unset = Sign in with Barmajiyat is off. */
  IDENTITY_PROJECT_ID: z.string().min(1).max(64).optional(),
  /**
   * BAR-77 (ADR-720, ADR-721): the passkey service (`barmajiyat-platform/services/passkey`) and this server's key in its list
   * (`mtb3a.<secret>`). Both set = on: /v1/me says `identity.passkeys` (so the offer never shows when one exists) and the
   * sign-in doors read the kill switch (`GET /v1/config`). Unset = the offer is hidden for linked accounts and the door stays on.
   */
  PASSKEY_SERVICE_URL: z.string().url().optional(),
  PASSKEY_SERVICE_SECRET: z.string().min(16).optional(),
  /**
   * BAR-78 (BAR-46, ADR-711 d3): the Team service (`barmajiyat-platform/services/team`) and this server's key in its list
   * (`mtb3a.<secret>`). TEAM_RECONCILER_ENABLED turns on the 5-minute MIRROR reconciler job (POST /jobs/v1/team-reconcile);
   * off (the default) it answers 404. On needs both of the others.
   */
  TEAM_RECONCILER_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2722: that job, and the first registration of a business, also send each business's name to the Team service, and send it
   * again after a rename. Never a personal profile's. Off (the default) = no name leaves. On needs TEAM_RECONCILER_ENABLED, and a
   * Team service of 0.21.0 or later to fill the businesses it already has. Names already sent stay when it is turned off.
   */
  TEAM_NAMES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2862: that job also sends each business's name in every language it has one, and its logo, and takes them back when
   * they are removed. Never a personal profile's. Off (the default) = none leaves. On needs TEAM_RECONCILER_ENABLED and a Team
   * service of 0.33.0 or later with its logo storage. Its own switch: TEAM_NAMES was already on when this was built.
   */
  TEAM_BRAND: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2571: this server is Barmajiyat's billing engine (`/engine/v1/**`, called by barmajiyat-platform `services/billing` alone).
   * Off (the default) every route and the job answer 404 and nobody's plan is read from it. On needs Stripe, the Identity project, and:
   * BILLING_ENGINE_TOKEN, the billing service's key here; BILLING_SERVICE_URL and BILLING_EVENTS_SECRET, where and how it is told of
   * changes. BILLING_ENGINE_OPERATOR_TOKEN opens the operator's own calls and nothing else:
   * the list of who pays, moving a person's plan or grant, and setup fees (BAR-152, BAR-238).
   */
  BILLING_ENGINE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  BILLING_ENGINE_TOKEN: z.string().min(32).optional(),
  BILLING_ENGINE_OPERATOR_TOKEN: z.string().min(32).optional(),
  BILLING_SERVICE_URL: z.string().url().optional(),
  BILLING_EVENTS_SECRET: z.string().min(32).optional(),
  /**
   * BAR-69 (ADR-711 d10): /v1/me's profile list follows the Team service for a person linked to Identity: removed from a
   * TEAM business = gone within a minute, a TEAM business without an MTB3A role listed as `teamNoAccess`. Off (the
   * default) = the list is MTB3A's own. On needs TEAM_SERVICE_URL and TEAM_SERVICE_SECRET.
   */
  TEAM_PROFILE_LIST: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1893: a person the team removed from a TEAM business is refused on their next request, within a minute, on every kind
   * of session. Off (the default) = MTB3A's own memberships decide alone. On needs TEAM_SERVICE_URL, TEAM_SERVICE_SECRET and
   * TEAM_RECONCILER_ENABLED, whose job records which businesses are TEAM; MIRROR and LEGACY ones are never asked about.
   */
  TEAM_ACCESS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * BAR-85 (decision A): team changes from MTB3A are confirmed on the Barmajiyat page first (`mode=confirm`, BAR-84), then
   * made with the Team service's two keys (POST /v1/team/*). Off (the default) = those routes answer 404. On needs
   * TEAM_SERVICE_URL, TEAM_SERVICE_SECRET, IDENTITY_PROJECT_ID and IDENTITY_RETURN_URL (the portal's exact `/identity/return`
   * entry in the page's allowlist). TEAM_CONFIRM_STRONG (BAR-51): also demand a passkey or the page's `second_factor` claim;
   * leave off until the page can put that claim in the token for the email code.
   */
  TEAM_CONFIRM: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  TEAM_CONFIRM_STRONG: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  IDENTITY_PAGE_ORIGIN: z.string().url().default('https://id.brmajiyat.com'),
  IDENTITY_RETURN_URL: z.string().url().optional(),
  TEAM_SERVICE_URL: z.string().url().optional(),
  TEAM_SERVICE_SECRET: z.string().min(16).optional(),
  /** BAR-38/BAR-45: the email-code service (mailbox proof of a link). Both set = on; unset = the link falls back to a fresh Identity sign-in. */
  EMAIL_CODE_URL: z.string().url().optional(),
  EMAIL_CODE_SECRET: z.string().min(16).optional(),
  /** MUT-595: a firm's own Malafat origin, `{slug}` for its address. A local tenant host in dev. */
  MALAFAT_ORIGIN_TEMPLATE: z
    .string()
    .default('https://{slug}.malafat.app')
    .refine((v) => v.includes('{slug}') && isMalafatOrigin(v.replace('{slug}', 'x')), 'must be an http(s) origin containing {slug}'),
  /** MUT-595 (MAL-1539): MTB3A's client id at every Malafat firm. */
  MALAFAT_SIGN_IN_CLIENT_ID: z.string().min(1).max(64).default('mtb3a'),
  /** MUT-559: the most pending and active accountants one profile may have (stops invite spam). */
  ACCOUNTANTS_PER_PROFILE_MAX: z.coerce.number().int().min(1).max(50).default(5),
  // MUT-1724 (ADR-512 §13.2): ACCOUNTANT_PLAN, ACCOUNTANT_FREE_CLIENTS and ACCOUNTANT_PLAN_MAX_CLIENTS are retired: no client-books cap.
  /**
   * MUT-560 (ADR-247): one-time share links to a period of a profile, opened with a PIN. Off, every share-link route
   * answers 404, so the server can deploy before the portal and phone screens (MUT-561..563). Only "true" turns it on.
   */
  SHARE_LINKS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-560: the most live share links one profile may have (stops link spam). */
  SHARE_LINKS_PER_PROFILE_MAX: z.coerce.number().int().min(1).max(50).default(10),
  /**
   * MUT-314 (ADR-248): period downloads (an Excel report and a receipts zip) for owners, accountants and share links.
   * Off, every download route answers 404, so the server can deploy before the buttons (MUT-561..564). Only "true" turns
   * it on; a link's download also needs SHARE_LINKS.
   */
  PERIOD_DOWNLOADS: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-1640 (ADR-742): a period's documents zip too large to stream inside one request is built by the background queue
   * and downloaded by a signed link. Needs PERIOD_DOWNLOADS, attachments and the Scheduler's background run.
   */
  DOCUMENTS_ZIP_JOB: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-2434: local QA only. The stream-time estimate (seconds) above which a documents zip is built by the job; 600
   * keeps it inside Cloud Run's 900 s. QA sets 1 to force `background: true` with a small period. Production and
   * staging refuse any other value.
   */
  DOCUMENTS_ZIP_DIRECT_MAX_SECONDS: z.coerce.number().int().positive().default(600),
  /** MUT-314: expense and income rows one Excel report may hold. */
  PERIOD_PACK_MAX_ROWS: z.coerce.number().int().min(1).max(200_000).default(20_000),
  /** MUT-314: bytes of receipts one receipts zip may hold (500 MiB; no ZIP64, so well below 4 GiB). */
  PERIOD_PACK_MAX_RECEIPT_BYTES: z.coerce.number().int().min(1).max(2 * 1024 * 1024 * 1024).default(500 * 1024 * 1024),
  /** MUT-314: download streams one instance serves at once; the next answers 429. */
  PERIOD_PACK_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(3),
  // MUT-436 (review D3/D5): an agent may add to the inbox only once the phone decodes 'mcp' and its minimum build is raised.
  MCP_INBOX_WRITES: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** MUT-2236: writes one OAuth grant may make in any 24 hours (add_expense, file_inbox_entry, start_receipt_upload). 0 refuses every write. */
  /** MUT-2237: comma-separated extra Origins a browser may call /mcp from (the portal's own is always allowed); empty = none. */
  MCP_ALLOWED_ORIGINS: z
    .string()
    .default('')
    .transform((v) => v.split(',').map((o) => o.trim()).filter(Boolean)),
  MCP_WRITES_PER_GRANT_PER_DAY: z.coerce.number().int().min(0).max(10_000).default(50),
  /**
   * MUT-361 (ADR-181 D7): the lapse gate — a READ_ONLY profile refuses session writes and a LOCKED one everything but
   * the records export (billing/gate.ts). On unless exactly "false": the operator's kill switch, e.g. while a pilot user
   * found by `npm run billing:uncovered` still waits for a grant, or until the phone build that reads the refusal ships.
   */
  BILLING_GATE: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  /**
   * MUT-360: Stripe (Secret Manager, mounted only once stripe_enabled is applied). A restricted key, read-only on
   * billing objects except, from MUT-362 (eng review D2), Write on Customers, Checkout Sessions and Customer portal;
   * both or neither — unset, the webhook, reconcile and billing sessions answer 503. A live key only where
   * API_KEY_ENVIRONMENT is live, so a test server can never read the real account.
   */
  STRIPE_SECRET_KEY: z.string().regex(/^(rk|sk)_(test|live)_[A-Za-z0-9_]+$/, 'must be a Stripe secret or restricted key (sk_/rk_)').optional(),
  STRIPE_WEBHOOK_SECRET: z.string().regex(/^whsec_[A-Za-z0-9_]+$/, 'must be a Stripe webhook signing secret (whsec_)').optional(),
  /**
   * MUT-525 (R6): QA only. A coupon id that replaces offers.json with one yearly offer and reads it uncached, so each
   * live QA run owns its coupon. Refused where API_KEY_ENVIRONMENT is live.
   */
  BILLING_OFFER_COUPON_ID: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'must be a Stripe coupon id').optional(),
  /** MUT-532: QA only, the same rule for the cancel flow's stay coupon (offers.json `stay`). Refused where live. */
  BILLING_STAY_COUPON_ID: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'must be a Stripe coupon id').optional(),
  /** MUT-534 (D9): QA only, the same rule for the come-back coupons (offers.json `comeback`), one per currency, set together. Refused where live. */
  BILLING_COMEBACK_COUPON_ID_ILS: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'must be a Stripe coupon id').optional(),
  BILLING_COMEBACK_COUPON_ID_USD: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'must be a Stripe coupon id').optional(),
  /** MUT-1105 (ADR-388): QA only, the same rule for the pilot offer's coupon (offers.json `pilot`), read uncached. Refused where live. */
  BILLING_PILOT_COUPON_ID: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'must be a Stripe coupon id').optional(),
  /**
   * MUT-533 (D3): the length of Stripe's Smart Retries window, in days, as the dashboard sets it (7, 14, 21 or 28).
   * The failed-card reminder goes at its midpoint; 28 keeps every mail key inside the 30-day send log.
   */
  BILLING_RETRY_WINDOW_DAYS: z.enum(['7', '14', '21', '28']).default('14').transform((v) => Number(v)),
  /** MUT-535 (D12): monthly summary mails per run; keep it well under MAIL_DAILY_CAP, which every other mail shares. */
  MONTHLY_SUMMARY_DAILY_SENDS: z.coerce.number().int().min(1).max(10_000).default(40),
  /** MUT-360 D2: the nightly Scheduler job's X-Job-Token (Terraform-generated). Unset = /jobs/* answers 503. */
  MUTABA3A_JOB_TOKEN: secret('MUTABA3A_JOB_TOKEN').optional(),
  /** MUT-1881 (ADR-543): Mthool's backend calls /partner/v1/MTHOOL/* with this as X-Service-Token. Secret Manager. Unset = those calls answer 503. */
  MTHOOL_SERVICE_TOKEN: secret('MTHOOL_SERVICE_TOKEN').optional(),
  /** MUT-1970 (ADR-557): Malafat's backend reads the business identity feed (/partner/v1/MALAFAT/events) with this as X-Service-Token. Secret Manager. Unset = those calls answer 503. */
  MALAFAT_SERVICE_TOKEN: secret('MALAFAT_SERVICE_TOKEN').optional(),
  /** MUT-1750 (ADR-518): Sondok's backend calls /partner/v1/SONDOK/* with this as X-Service-Token. Secret Manager. Unset = those calls answer 503 (404 while PARTNER_APPS is off). */
  SONDOK_SERVICE_TOKEN: secret('SONDOK_SERVICE_TOKEN').optional(),
  /** MUT-1843 (ADR-755): Makhzan's backend reads /partner/v1/DOCS/entitlements with this as X-Service-Token. Secret Manager. Unset = 503 (404 while PARTNER_APPS is off). */
  DOCS_SERVICE_TOKEN: secret('DOCS_SERVICE_TOKEN').optional(),
  /** MUT-2505: the business setup page's backend calls the setup routes with this as X-Service-Token, beside the person's token. Secret Manager. Unset = those calls answer 503. */
  SETUP_SERVICE_TOKEN: secret('SETUP_SERVICE_TOKEN').optional(),
  /**
   * MUT-434 (D19): the secret an agent's renewed tokens are derived under, so a retried refresh gets the same pair.
   * Secret Manager. Needs PORTAL_ORIGIN (the issuer). Unset = the OAuth endpoints and /mcp answer 503. Rotating it
   * breaks only retries inside the 30-second window; rotating SESSION_TOKEN_PEPPER is what signs agents out.
   */
  OAUTH_DERIVE_KEY: secret('OAUTH_DERIVE_KEY').optional(),
  /**
   * MUT-148 (ADR-091): the api project's DSN (Secret Manager, mounted once sentry_enabled is applied). Unset = no
   * error reports. Only an EU-region DSN starts: a US one would send events outside the region ADR-091 chose (D5).
   */
  SENTRY_DSN: z.string().regex(SENTRY_EU_DSN, 'must be an https DSN on the EU region, https://<key>@<org>.ingest.de.sentry.io/<project>').optional(),
  /** The environment events are filed under. Unset = NODE_ENV. */
  SENTRY_ENVIRONMENT: z.string().min(1).max(64).optional(),
  /**
   * ADR-236: release-only error reports. Unset = report only when NODE_ENV is production; `false` = never (local
   * release builds, QA, e2e); `true` = report from any environment, only to check the integration.
   */
  SENTRY_ENABLED: z.enum(['true', 'false']).optional(),
  /** MUT-1018: the Mutaba3a PostHog project key (`phc_…`, public) for the server's `receipt_ai_read`. Unset = nothing is sent. */
  POSTHOG_PROJECT_KEY: z.string().regex(/^phc_[A-Za-z0-9]{20,}$/, 'must be a PostHog project key, phc_…').optional(),
  /** ADR-236: `false` forces PostHog off even in production; `true` forces it on anywhere, only to check the integration. */
  POSTHOG_ENABLED: z.enum(['true', 'false']).optional(),
  /**
   * MUT-359 (ADR-159 §5): which transport sends mail. `noop` (default) sends nothing; `log` and `memory` are for
   * development and tests only (refused in production, D14); `resend` needs every RESEND_/MAIL_ value below.
   */
  MAILER: z.enum(['resend', 'log', 'memory', 'noop']).default('noop'),
  /** MUT-366: POST /v1/signups answers 404 until this is "true"; the server refuses to start with it on and no mailer. Recovery is never behind it. */
  SELF_SIGNUP_ENABLED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * MUT-366 (D7): Cloudflare Turnstile's secret (Secret Manager). Outside production, unset = Cloudflare's published
   * always-pass test secret (2x… always fails, for QA), answered without a network call. Production needs a real
   * one once mail or signup is on, and refuses a test one.
   */
  TURNSTILE_SECRET: z.string().min(1).max(200).optional(),
  /** MUT-366 (ADR-159 §5): signup and recovery answer no earlier than this many ms after the request began. */
  SIGNUP_RESPONSE_FLOOR_MS: z.coerce.number().int().min(0).max(10_000).default(SELF_SERVICE_POLICY.signupFloorMs),
  RECOVERY_RESPONSE_FLOOR_MS: z.coerce.number().int().min(0).max(10_000).default(SELF_SERVICE_POLICY.recoveryFloorMs),
  /** no-reply@<apex>, written by Terraform from config/hosts.json. One plain address; the display name is the product's. */
  MAIL_FROM_ADDRESS: z.string().email().max(254).optional(),
  /** MUT-893: the Arabic From display name; absent = «متابعة». `MTB3A` brings back the Latin name. */
  MAIL_SENDER_NAME_AR: z.string().trim().min(1).max(60).refine((v) => !/\p{Cc}/u.test(v), 'must not contain control characters').optional(),
  /** Where replies go (D6). */
  MAIL_REPLY_TO: z.string().email().max(254).optional(),
  /** Mutaba3a's sending key, restricted to its domain (Secret Manager). */
  RESEND_API_KEY: z.string().regex(/^re_[A-Za-z0-9_]+$/, 'must be a Resend API key (re_…)').optional(),
  /** The Resend webhook's signing secret (Secret Manager). Alone, it turns the bounce webhook on (D20). */
  RESEND_WEBHOOK_SECRET: z.string().regex(/^whsec_[A-Za-z0-9+/=]+$/, 'must be a Resend/Svix signing secret (whsec_…)').optional(),
  /** Sends in any rolling 24 h. Required with resend, set below the shared Resend plan's limit (D18); 500 elsewhere. */
  MAIL_DAILY_CAP: z.coerce.number().int().min(1).optional(),
  /** The part of the daily cap only recovery mail (reset, finish setup) may use. Default: 10 % of the cap, rounded up. */
  MAIL_SECURITY_RESERVE: z.coerce.number().int().min(0).optional(),
  /** Sends to one address in any rolling 24 h (D17). */
  MAIL_RECIPIENT_DAILY_CAP: z.coerce.number().int().min(1).default(10),
  /** MUT-367's review digest goes here (at most one an hour while signups wait). Unset = no digest. */
  OPERATOR_ALERT_EMAIL: z.string().email().max(254).optional(),
  /**
   * MUT-367 (ADR-159 §7a, D3): how the signup screen checks a domain. `dns` asks DNS and RDAP; `fixture` answers from
   * a fixed table of `.example` domains (tests, QA, development) and is refused in production. Unset = `dns` in
   * production, `fixture` elsewhere.
   */
  EMAIL_DOMAIN_CHECKER: z.enum(['dns', 'fixture']).optional(),
  /**
   * MUT-474: how many profiles one person may own on a dev server, so local QA runs that each make a throwaway
   * profile don't hit the product limit (MAX_OWNED_PROFILES, 6) part-way. Never below it; refused in production and
   * staging. Unset = the product limit.
   */
  QA_MAX_OWNED_PROFILES: z.coerce.number().int().min(6).max(1000).optional(),
  /**
   * MUT-1187: local QA only. Per-user invites per hour (accountant, owner and firm-member invites) and the firm-member
   * per-firm daily budget, so repeated release-qa seeds don't trip 429 and force an API restart. Never below the
   * product limits (20 an hour); refused in production and staging. Unset = the product limits.
   */
  QA_INVITE_RATE_PER_HOUR: z.coerce.number().int().min(20).max(100_000).optional(),
  /** MUT-1187: local QA only. Period-download mints per person per hour ("Busy right now"). Never below 30; refused in production and staging. */
  QA_DOWNLOAD_MINT_PER_HOUR: z.coerce.number().int().min(30).max(100_000).optional(),
  /**
   * MUT-441: local QA only. How long an in-process read waits before it starts, standing in for Cloud Tasks' dispatch
   * and a cold start, so the release-QA spec can see the portal's "Reading…" state. Refused in production and staging.
   */
  QA_READ_DELAY_MS: z.coerce.number().int().min(0).max(60_000).optional(),
  /**
   * MUT-641 (ADR-265): who signs issued-document PDFs. Unset = `dev` outside production (a throwaway authority made in
   * the process, nothing on disk) and `off` in production, where the PDF routes answer 503 SIGNING_NOT_CONFIGURED
   * until the certificate is in place: a document is never handed out unsigned. `dev` is refused in production.
   * `kms` signs with a Cloud KMS key and needs its key version, its certificate chain and a time-stamp authority.
   */
  ISSUING_SIGNER: z.enum(['dev', 'kms', 'off']).optional(),
  ISSUING_SIGNING_KMS_KEY: z
    .string()
    .regex(/^projects\/[^/]+\/locations\/[^/]+\/keyRings\/[^/]+\/cryptoKeys\/[^/]+\/cryptoKeyVersions\/\d+$/, 'must be a Cloud KMS key version: projects/…/cryptoKeyVersions/N')
    .optional(),
  /** The certificate the certifying authority issued for the KMS key, then its issuers (PEM). Public: never a key. */
  ISSUING_SIGNING_CERT_CHAIN: z
    .string()
    .refine((pem) => pem.includes('-----BEGIN CERTIFICATE-----'), 'must hold PEM certificates')
    .refine((pem) => !/PRIVATE KEY/.test(pem), 'holds a private key: the signing key stays in Cloud KMS and never travels in configuration')
    .optional(),
  /**
   * An RFC 3161 time-stamp authority: the certifying authority's, or a public one (Sectigo over https) until then.
   * Unset outside `kms` = the development authority's. https on production and staging; plain http only elsewhere
   * (a test against DigiCert's http-only service).
   */
  ISSUING_TSA_URL: z
    .string()
    .url()
    .refine((value) => /^https?:\/\//.test(value), 'must be an http(s) URL')
    .optional(),
  ISSUING_SIGNING_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30_000).default(10_000),
  /**
   * MUT-855 (PAdES, design D1): the level issued-document signatures leave at. B-LT (default) adds a DSS with the
   * revocation data of the signer's and the time-stamp authority's chains, read from the URLs in the certificates;
   * B-T is the kill switch (MUT-641's signature and time-stamp only) if a revocation source misbehaves. MUT-1865:
   * B-LTA (default) adds a document time-stamp after the DSS, and the DSS for its authority; B-LT stops before it.
   */
  ISSUING_SIGNATURE_LEVEL: z.enum(['B-T', 'B-LT', 'B-LTA']).default('B-LTA'),
});

const APP_ASSOCIATION_KEYS = ['APPLE_TEAM_ID', 'APPLE_BUNDLE_ID', 'ANDROID_PACKAGE_NAME', 'ANDROID_SHA256_FINGERPRINTS'] as const;
/** MUT-2379: a developer's Android debug key. Production never vouches for it: an app signed with it would get the domain's links and saved credentials. */
const ANDROID_DEBUG_FINGERPRINT = 'B1:21:BC:06:04:1F:71:00:CD:E0:9E:48:AB:89:E9:74:3B:74:79:10:58:48:EC:32:BB:62:E4:A2:40:23:46:5E';
const MIN_BUILD_PLATFORMS = [
  { min: 'IOS_MIN_BUILD', recommended: 'IOS_RECOMMENDED_BUILD' },
  { min: 'ANDROID_MIN_BUILD', recommended: 'ANDROID_RECOMMENDED_BUILD' },
] as const;

/** `loadConfig` fills SENTRY_ENVIRONMENT in from NODE_ENV and the mail caps from their defaults, so they are always set. */
function previousSealKeys(raw: string | undefined): string[] {
  return (raw ?? '').split(',').map((k) => k.trim()).filter(Boolean);
}

/** MUT-838: the two-step keys, newest first: TWO_FACTOR_SEAL_KEY (elsewhere derived from the pepper), then the earlier ones. */
export function twoFactorSealKeys(config: { TWO_FACTOR_SEAL_KEY?: string | undefined; TWO_FACTOR_SEAL_KEY_PREVIOUS?: string | undefined; SESSION_TOKEN_PEPPER: string }): string[] {
  return [config.TWO_FACTOR_SEAL_KEY ?? `pepper:${config.SESSION_TOKEN_PEPPER}`, ...previousSealKeys(config.TWO_FACTOR_SEAL_KEY_PREVIOUS)];
}

export type Config = Omit<z.infer<typeof envSchema>, 'SENTRY_ENVIRONMENT' | 'MAIL_DAILY_CAP' | 'MAIL_SECURITY_RESERVE' | 'EMAIL_DOMAIN_CHECKER'> & {
  SENTRY_ENVIRONMENT: string;
  EMAIL_DOMAIN_CHECKER: 'dns' | 'fixture';
  MAIL_DAILY_CAP: number;
  MAIL_SECURITY_RESERVE: number;
};

/** MUT-359: the cap outside `resend`, where nothing real is sent. */
export const DEFAULT_MAIL_DAILY_CAP = 500;
const RESEND_REQUIRED = ['MAIL_FROM_ADDRESS', 'MAIL_REPLY_TO', 'RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET', 'MAIL_DAILY_CAP'] as const;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new ConfigError(`Invalid configuration:\n${lines.join('\n')}`);
  }
  const config = parsed.data;
  const attachments = attachmentsConfig(config);
  const setKeys = APP_ASSOCIATION_KEYS.filter((key) => config[key] !== undefined);
  if (setKeys.length > 0 && setKeys.length < APP_ASSOCIATION_KEYS.length) {
    const missing = APP_ASSOCIATION_KEYS.filter((key) => !setKeys.includes(key));
    throw new ConfigError(
      `Invalid configuration:\n  app association (${APP_ASSOCIATION_KEYS.join(', ')}): all four or none must be set; missing ${missing.join(', ')}`,
    );
  }
  // A string like "," passes the schema's min(1), but every entry is blank
  // once well-known.ts trims and filters it — refuse at boot rather than
  // silently serving assetlinks.json with an empty fingerprint list.
  if (config.ANDROID_SHA256_FINGERPRINTS && !config.ANDROID_SHA256_FINGERPRINTS.split(',').some((fp) => fp.trim().length > 0)) {
    throw new ConfigError('Invalid configuration:\n  ANDROID_SHA256_FINGERPRINTS: must contain at least one non-blank fingerprint');
  }
  if (config.NODE_ENV === 'production' && config.ANDROID_SHA256_FINGERPRINTS?.toUpperCase().includes(ANDROID_DEBUG_FINGERPRINT)) {
    throw new ConfigError('Invalid configuration:\n  ANDROID_SHA256_FINGERPRINTS: the Android debug key is not allowed in production');
  }
  // MUT-2243 (pen-test hardening, MUT-2232): without PORTAL_ORIGIN every link, CSRF check and OAuth issuer falls back to the
  // request's own Host header, which a caller chooses. Deployed servers must name their origin, over https.
  if (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') {
    if (!config.PORTAL_ORIGIN) {
      throw new ConfigError(`Invalid configuration:\n  PORTAL_ORIGIN: required on ${config.NODE_ENV}, the origin links and the same-origin check point at (not taken from the request's Host header)`);
    }
    if (!isBareHttpsOrigin(config.PORTAL_ORIGIN)) {
      throw new ConfigError(`Invalid configuration:\n  PORTAL_ORIGIN: must be a bare https origin on ${config.NODE_ENV} (scheme and host, no path), got "${config.PORTAL_ORIGIN}"`);
    }
  }
  if (config.FRONT_DOOR_TOKEN && !config.PORTAL_ORIGIN) {
    throw new ConfigError('Invalid configuration:\n  FRONT_DOOR_TOKEN: needs PORTAL_ORIGIN, the origin the front door serves the portal on');
  }
  if (config.OAUTH_DERIVE_KEY && !config.PORTAL_ORIGIN) {
    throw new ConfigError('Invalid configuration:\n  OAUTH_DERIVE_KEY: needs PORTAL_ORIGIN, the OAuth issuer and the origin /mcp is served on');
  }
  try {
    webauthnConfigOf({ rpId: config.WEBAUTHN_RP_ID, origins: config.WEBAUTHN_ORIGINS, portalOrigin: config.PORTAL_ORIGIN });
  } catch (err) {
    throw new ConfigError(`Invalid configuration:\n  ${(err as Error).message}`);
  }
  if (config.PORTAL_LEGACY_REDIRECT && !config.FRONT_DOOR_TOKEN) {
    throw new ConfigError('Invalid configuration:\n  PORTAL_LEGACY_REDIRECT: needs FRONT_DOOR_TOKEN, or every visit would be redirected, the new host\'s included');
  }
  if (config.FCM_SERVICE_ACCOUNT_JSON !== undefined && config.FCM_PROJECT_ID === undefined) {
    throw new ConfigError('Invalid configuration:\n  FCM_PROJECT_ID: FCM_SERVICE_ACCOUNT_JSON needs FCM_PROJECT_ID');
  }
  if ((config.STRIPE_SECRET_KEY === undefined) !== (config.STRIPE_WEBHOOK_SECRET === undefined)) {
    const missing = config.STRIPE_SECRET_KEY === undefined ? 'STRIPE_SECRET_KEY' : 'STRIPE_WEBHOOK_SECRET';
    throw new ConfigError(`Invalid configuration:\n  ${missing}: STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are set together or not at all`);
  }
  if (config.STRIPE_SECRET_KEY && /^(rk|sk)_live_/.test(config.STRIPE_SECRET_KEY) && config.API_KEY_ENVIRONMENT !== 'live') {
    throw new ConfigError('Invalid configuration:\n  STRIPE_SECRET_KEY: a live Stripe key needs API_KEY_ENVIRONMENT=live');
  }
  // MUT-360 review: the live server reads billing objects only, so a full-access key (or a test key, whose test-mode
  // subscriptions would then cover real people) is refused there.
  if (config.STRIPE_SECRET_KEY && config.API_KEY_ENVIRONMENT === 'live' && !/^rk_live_/.test(config.STRIPE_SECRET_KEY)) {
    throw new ConfigError('Invalid configuration:\n  STRIPE_SECRET_KEY: a live server needs a restricted live key (rk_live_…), never sk_ or a test key');
  }
  if (config.BILLING_OFFER_COUPON_ID && config.API_KEY_ENVIRONMENT === 'live') {
    throw new ConfigError('Invalid configuration:\n  BILLING_OFFER_COUPON_ID: the QA coupon override is never set on a live server; the live offers are offers.json');
  }
  if ((config.BILLING_COMEBACK_COUPON_ID_ILS || config.BILLING_COMEBACK_COUPON_ID_USD) && config.API_KEY_ENVIRONMENT === 'live') {
    throw new ConfigError('Invalid configuration:\n  BILLING_COMEBACK_COUPON_ID_ILS/_USD: the QA coupon overrides are never set on a live server; the live offers are offers.json');
  }
  if (Boolean(config.BILLING_COMEBACK_COUPON_ID_ILS) !== Boolean(config.BILLING_COMEBACK_COUPON_ID_USD)) {
    throw new ConfigError('Invalid configuration:\n  BILLING_COMEBACK_COUPON_ID_ILS/_USD: set both or neither');
  }
  if (config.BILLING_STAY_COUPON_ID && config.API_KEY_ENVIRONMENT === 'live') {
    throw new ConfigError('Invalid configuration:\n  BILLING_STAY_COUPON_ID: the QA coupon override is never set on a live server; the live offers are offers.json');
  }
  if (config.BILLING_PILOT_COUPON_ID && config.API_KEY_ENVIRONMENT === 'live') {
    throw new ConfigError('Invalid configuration:\n  BILLING_PILOT_COUPON_ID: the QA coupon override is never set on a live server; the live offers are offers.json');
  }
  if (config.OPEN_SIGNUP && !config.STARTER_PLAN) {
    throw new ConfigError('Invalid configuration:\n  OPEN_SIGNUP: needs STARTER_PLAN, or every webmail address would open with a free 14-day trial');
  }
  if (config.DEVICE_SIGNUP && !(config.SELF_SIGNUP_ENABLED && config.OPEN_SIGNUP)) {
    throw new ConfigError('Invalid configuration:\n  DEVICE_SIGNUP: needs SELF_SIGNUP_ENABLED and OPEN_SIGNUP, so every account the phone makes opens at once on Starter');
  }
  if (config.SIGNUP_BARMAJIYAT_ONLY && !config.IDENTITY_PROJECT_ID) {
    throw new ConfigError('Invalid configuration:\n  SIGNUP_BARMAJIYAT_ONLY: needs IDENTITY_PROJECT_ID, or nobody new could get in');
  }
  if (config.BARMAJIYAT_REQUIRED && !config.IDENTITY_PROJECT_ID) {
    throw new ConfigError('Invalid configuration:\n  BARMAJIYAT_REQUIRED: needs IDENTITY_PROJECT_ID, or everyone would be asked for an account nobody can link');
  }
  if (!config.BARMAJIYAT_REQUIRED && (config.BARMAJIYAT_REQUIRED_IOS_FROM_BUILD !== undefined || config.BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD !== undefined)) {
    throw new ConfigError('Invalid configuration:\n  BARMAJIYAT_REQUIRED_IOS_FROM_BUILD and BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD: need BARMAJIYAT_REQUIRED, which they narrow');
  }
  if ((config.BARMAJIYAT_REQUIRED_IOS_FROM_BUILD === undefined) !== (config.BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD === undefined)) {
    throw new ConfigError('Invalid configuration:\n  BARMAJIYAT_REQUIRED_IOS_FROM_BUILD and BARMAJIYAT_REQUIRED_ANDROID_FROM_BUILD: set both or neither, or a phone that says it is the other platform is never asked');
  }
  if (config.DEVICE_SIGNUP_CAPTCHA && !config.DEVICE_SIGNUP) {
    throw new ConfigError('Invalid configuration:\n  DEVICE_SIGNUP_CAPTCHA: needs DEVICE_SIGNUP, whose create ask it checks');
  }
  // The raw value: outside production an unset secret falls back to the always-pass test secret, which would make the
  // check pass every bot without anyone having chosen that. A test secret set on purpose (QA) is allowed outside production.
  if (config.DEVICE_SIGNUP_CAPTCHA && !config.TURNSTILE_SECRET) {
    throw new ConfigError('Invalid configuration:\n  DEVICE_SIGNUP_CAPTCHA: needs TURNSTILE_SECRET set, or the check could only pass everyone or fail everyone');
  }
  receiptReadingConfig(config);
  issuingSignerConfig(config);
  collectionsConfig(config);
  if (config.DOCUMENT_TYPES_STAND_IN && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging')) {
    throw new ConfigError(`Invalid configuration:\n  DOCUMENT_TYPES_STAND_IN: the stand-in forgets on restart; development and local QA only, never ${config.NODE_ENV}`);
  }
  if (config.QA_MAX_OWNED_PROFILES !== undefined && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging')) {
    throw new ConfigError(`Invalid configuration:\n  QA_MAX_OWNED_PROFILES: the profile cap override is for the dev server and local QA only, never ${config.NODE_ENV}`);
  }
  if (config.DOCUMENTS_ZIP_DIRECT_MAX_SECONDS !== 600 && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging')) {
    throw new ConfigError(`Invalid configuration:\n  DOCUMENTS_ZIP_DIRECT_MAX_SECONDS: the stream-time override is for the dev server and local QA only, never ${config.NODE_ENV}`);
  }
  for (const name of ['QA_INVITE_RATE_PER_HOUR', 'QA_DOWNLOAD_MINT_PER_HOUR'] as const) {
    if (config[name] !== undefined && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging')) {
      throw new ConfigError(`Invalid configuration:\n  ${name}: the rate-limit override is for the dev server and local QA only, never ${config.NODE_ENV}`);
    }
  }
  for (const { min, recommended } of MIN_BUILD_PLATFORMS) {
    const floor = config[min];
    const target = config[recommended];
    if (floor !== undefined && target !== undefined && target < floor) {
      throw new ConfigError(`Invalid configuration:\n  ${recommended}: must be >= ${min} (${target} < ${floor})`);
    }
  }
  return { ...config, ...attachments, SENTRY_ENVIRONMENT: config.SENTRY_ENVIRONMENT ?? config.NODE_ENV, ...mailConfig(config), TURNSTILE_SECRET: turnstileSecret(config), EMAIL_DOMAIN_CHECKER: domainChecker(config) };
}

/** MUT-2322 (the MUT-2326 gate): production runs Collections only once each country's rules and wording are reviewed and approved. */
export function collectionsConfig(config: Pick<z.infer<typeof envSchema>, 'COLLECTIONS' | 'NODE_ENV'>, unreviewed: () => string[] = unreviewedCollectionCountries): void {
  if (!config.COLLECTIONS || config.NODE_ENV !== 'production') return;
  const pending = unreviewed();
  if (pending.length > 0) {
    throw new ConfigError(`Invalid configuration:\n  COLLECTIONS: the collection rules and wording for ${pending.join(', ')} are not yet reviewed and approved (MUT-2326; set reviewed.on in the jurisdiction pack); keep COLLECTIONS=false in production until then`);
  }
}

/** MUT-641 (ADR-265): production signs only with a real certificate, and a KMS signer has everything it needs. */
function issuingSignerConfig(config: z.infer<typeof envSchema>): void {
  const refuse = (name: string, why: string): never => {
    throw new ConfigError(`Invalid configuration:\n  ${name}: ${why}`);
  };
  if (config.ISSUING_SIGNER === 'dev' && config.NODE_ENV === 'production') {
    refuse('ISSUING_SIGNER', 'the development authority signs for development, tests and QA only; production signs with the certificate in Cloud KMS (kms) or not at all (off)');
  }
  if (config.ISSUING_SIGNER === 'kms') {
    for (const name of ['ISSUING_SIGNING_KMS_KEY', 'ISSUING_SIGNING_CERT_CHAIN', 'ISSUING_TSA_URL'] as const) {
      if (!config[name]) refuse(name, 'ISSUING_SIGNER=kms needs the key version, its certificate chain and a time-stamp authority');
    }
  }
  // MUT-641 (review): over plain http anyone on the path could answer with a token signed by a certificate of their own.
  if (config.ISSUING_TSA_URL && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') && !isHttpsOrLocalHttp(config.ISSUING_TSA_URL)) {
    refuse('ISSUING_TSA_URL', `a time-stamp authority is reached over https on ${config.NODE_ENV} (e.g. https://timestamp.sectigo.com)`);
  }
}

/** MUT-441: the refusals for the server's receipt reader (the kill switch, the queue and the job's OIDC check). */
function receiptReadingConfig(config: z.infer<typeof envSchema>): void {
  const refuse = (name: string, why: string): never => {
    throw new ConfigError(`Invalid configuration:\n  ${name}: ${why}`);
  };
  if (config.SERVER_OCR && !config.OCR_URL) refuse('OCR_URL', 'SERVER_OCR needs the OCR service\'s URL');
  if (config.BANK_STATEMENTS && !config.SERVER_OCR) refuse('BANK_STATEMENTS', 'statements are read on the OCR service: turn SERVER_OCR on');
  if (config.INVOICE_INBOX && !config.SERVER_OCR) refuse('INVOICE_INBOX', 'the inbox reads invoices on the OCR service: turn SERVER_OCR on');
  // MUT-1297: copies become inbox items.
  if (config.INVOICE_COPIES && !config.INVOICE_INBOX) refuse('INVOICE_COPIES', 'copies become invoice-inbox items: turn INVOICE_INBOX on');
  // MUT-1014: the receipt AI fallback runs inside the receipt reads. MUT-1319 (ADR-464): it calls Anthropic's own API
  // with its key (the default), or Vertex AI in the EU with the project.
  const deployedEnv = config.NODE_ENV === 'production' || config.NODE_ENV === 'staging';
  const callsModel = config.RECEIPT_AI && !config.RECEIPT_AI_FAKE;
  const onVertex = config.RECEIPT_AI_PROVIDER === 'vertex';
  if (config.RECEIPT_AI && !config.SERVER_OCR) refuse('RECEIPT_AI', 'AI reading runs inside the receipt reads: turn SERVER_OCR on');
  if (config.AGENT_REVIEWS && !config.BANK_STATEMENTS) refuse('AGENT_REVIEWS', 'what an agent sends is reviewed on the statements routes: turn BANK_STATEMENTS on');
  if (config.STATEMENT_AI && !(config.RECEIPT_AI && config.BANK_STATEMENTS)) refuse('STATEMENT_AI', 'the statement AI step needs RECEIPT_AI (its opt-in, plan and cap) and BANK_STATEMENTS');
  if (callsModel && !onVertex && !config.RECEIPT_AI_ANTHROPIC_API_KEY) refuse('RECEIPT_AI_ANTHROPIC_API_KEY', 'RECEIPT_AI_PROVIDER=anthropic needs the Anthropic API key (Secret Manager); or set RECEIPT_AI=false');
  if (callsModel && onVertex && !config.VERTEX_PROJECT) refuse('VERTEX_PROJECT', 'RECEIPT_AI needs the Vertex AI project to call');
  if (config.RECEIPT_AI_FAKE && deployedEnv) refuse('RECEIPT_AI_FAKE', `the fake model is for the dev server and local QA only, never ${config.NODE_ENV}`);
  // MUT-1244: support drafts call the same provider with its own model.
  if (config.SUPPORT_AI_DRAFTS_ENABLED && !onVertex && !config.RECEIPT_AI_ANTHROPIC_API_KEY) refuse('RECEIPT_AI_ANTHROPIC_API_KEY', 'SUPPORT_AI_DRAFTS_ENABLED with RECEIPT_AI_PROVIDER=anthropic needs the Anthropic API key; or set SUPPORT_AI_DRAFTS_ENABLED=false');
  if (config.SUPPORT_AI_DRAFTS_ENABLED && onVertex && !config.VERTEX_PROJECT) refuse('VERTEX_PROJECT', 'SUPPORT_AI_DRAFTS_ENABLED needs the Vertex AI project to call');
  if (config.SUPPORT_AI_DRAFTS_ENABLED && !config.SUPPORT_AI_DRAFTS_PRIVACY_BASIS) refuse('SUPPORT_AI_DRAFTS_PRIVACY_BASIS', 'SUPPORT_AI_DRAFTS_ENABLED needs the privacy basis in place (policy or consent, MUT-1512); or set SUPPORT_AI_DRAFTS_ENABLED=false');
  if (deployedEnv && onVertex && config.VERTEX_LOCATION !== 'eu') refuse('VERTEX_LOCATION', `receipts are processed in the EU on ${config.NODE_ENV}: eu`);
  if (config.SERVER_OCR && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') && !config.READ_QUEUE) {
    refuse('READ_QUEUE', `SERVER_OCR on ${config.NODE_ENV} reads through Cloud Tasks; in-process reads are for the dev server and local QA only`);
  }
  // MUT-595: a stub Malafat at http://{slug}.lvh.me for local QA (it resolves to 127.0.0.1); never plain http beyond.
  if (!config.MALAFAT_ORIGIN_TEMPLATE.startsWith('https://') && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging')) {
    refuse('MALAFAT_ORIGIN_TEMPLATE', `Malafat is reached over https on ${config.NODE_ENV}`);
  }
  if (config.OAUTH_CLIENT_LOCAL_HTTP && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging')) {
    refuse('OAUTH_CLIENT_LOCAL_HTTP', `a client's keys are fetched over https on ${config.NODE_ENV}`);
  }
  if (config.TAX_AUTHORITY_ENV) {
    for (const name of ['TAX_AUTHORITY_CLIENT_ID', 'TAX_AUTHORITY_CLIENT_SECRET', 'TAX_AUTHORITY_REDIRECT_URI'] as const) if (!config[name]) refuse(name, 'TAX_AUTHORITY_ENV needs it');
    if (config.TAX_AUTHORITY_ENV === 'production') {
      for (const name of ['TAX_AUTHORITY_BASE_URL', 'TAX_AUTHORITY_FILES_BASE_URL', 'TAX_AUTHORITY_SOFTWARE_NUMBER', 'TAX_AUTHORITY_TOKEN_KEY'] as const) if (!config[name]) refuse(name, 'the production Tax Authority takes no sandbox defaults: set it');
    }
    if ((config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') && !config.TAX_AUTHORITY_TOKEN_KEY) refuse('TAX_AUTHORITY_TOKEN_KEY', `stored tokens need their own key on ${config.NODE_ENV}`);
  }
  if (config.CLIENT_IDENTITY && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') && !config.PROFILE_PII_KEY) {
    refuse('PROFILE_PII_KEY', `business profiles' ID numbers need their own key on ${config.NODE_ENV}`);
  }
  // MUT-2743: the form that confirms an address abroad opens only with core issuing on, so a deadline alone would lock businesses out.
  if (config.BILLING_DETAILS_DUE && !config.CORE_INVOICING) refuse('BILLING_DETAILS_DUE', 'the deadline needs CORE_INVOICING: without it a business past the day can\'t open the form that ends it');
  const makhzan = [config.MAKHZAN_URL, config.MAKHZAN_SERVICE_KEY, config.MAKHZAN_WEBHOOK_SECRET];
  if (makhzan.some(Boolean) && !makhzan.every(Boolean)) refuse('MAKHZAN_URL', 'Makhzan needs MAKHZAN_URL, MAKHZAN_SERVICE_KEY and MAKHZAN_WEBHOOK_SECRET, or none of them');
  if (deployedEnv && config.MAKHZAN_URL && !config.MAKHZAN_URL.startsWith('https://')) refuse('MAKHZAN_URL', `the key and clients' documents travel to it: https only on ${config.NODE_ENV}`);
  if (deployedEnv && !config.MAKHZAN_PAGES_URL.startsWith('https://')) refuse('MAKHZAN_PAGES_URL', `people are sent there: https only on ${config.NODE_ENV}`);
  if (Boolean(config.PASSKEY_SERVICE_URL) !== Boolean(config.PASSKEY_SERVICE_SECRET)) refuse('PASSKEY_SERVICE_URL', 'the passkey service needs both PASSKEY_SERVICE_URL and PASSKEY_SERVICE_SECRET, or neither');
  if (config.BILLING_ENGINE) {
    for (const name of ['STRIPE_SECRET_KEY', 'IDENTITY_PROJECT_ID', 'BILLING_ENGINE_TOKEN', 'BILLING_SERVICE_URL', 'BILLING_EVENTS_SECRET'] as const) if (!config[name]) refuse(name, 'BILLING_ENGINE needs it');
    if (config.BILLING_ENGINE_OPERATOR_TOKEN !== undefined && config.BILLING_ENGINE_OPERATOR_TOKEN === config.BILLING_ENGINE_TOKEN) refuse('BILLING_ENGINE_OPERATOR_TOKEN', 'the operator has a key of their own');
  }
  if (config.TEAM_RECONCILER_ENABLED && !(config.TEAM_SERVICE_URL && config.TEAM_SERVICE_SECRET)) refuse('TEAM_RECONCILER_ENABLED', 'the reconciler needs TEAM_SERVICE_URL and TEAM_SERVICE_SECRET');
  if (config.TEAM_NAMES && !config.TEAM_RECONCILER_ENABLED) refuse('TEAM_NAMES', 'sending names needs TEAM_RECONCILER_ENABLED, whose job sends them');
  if (config.TEAM_BRAND && !config.TEAM_RECONCILER_ENABLED) refuse('TEAM_BRAND', 'sending names and logos needs TEAM_RECONCILER_ENABLED, whose job sends them');
  if (config.TEAM_PROFILE_LIST && !(config.TEAM_SERVICE_URL && config.TEAM_SERVICE_SECRET)) refuse('TEAM_PROFILE_LIST', 'the Team profile list needs TEAM_SERVICE_URL and TEAM_SERVICE_SECRET');
  if (config.TEAM_ACCESS && !(config.TEAM_SERVICE_URL && config.TEAM_SERVICE_SECRET && config.TEAM_RECONCILER_ENABLED)) refuse('TEAM_ACCESS', 'the Team access check needs TEAM_SERVICE_URL, TEAM_SERVICE_SECRET and TEAM_RECONCILER_ENABLED (its job records which businesses are TEAM)');
  if (config.MALAFAT_MONEY_RIGHTS && !config.TEAM_ACCESS) refuse('MALAFAT_MONEY_RIGHTS', 'money rights are given to people on the team and end with it: turn TEAM_ACCESS on first');
  if (config.TEAM_CONFIRM && !(config.TEAM_SERVICE_URL && config.TEAM_SERVICE_SECRET && config.IDENTITY_PROJECT_ID && config.IDENTITY_RETURN_URL)) refuse('TEAM_CONFIRM', 'team changes need TEAM_SERVICE_URL, TEAM_SERVICE_SECRET, IDENTITY_PROJECT_ID and IDENTITY_RETURN_URL');
  if (config.ONE_BUSINESS_IDENTITY && !config.CLIENT_IDENTITY) refuse('ONE_BUSINESS_IDENTITY', 'Business details own the identity: turn CLIENT_IDENTITY on first');
  if (config.FORM_101 && !config.PAYROLL) refuse('FORM_101', 'Form 101 lives inside payroll: turn PAYROLL on first');
  if (config.PAYROLL_HOURS && !config.PAYROLL) refuse('PAYROLL_HOURS', 'months of hours are filed under payroll: turn PAYROLL on first');
  if (config.FORM_101_SIGNER === 'inApp' && !config.FORM_101_SIGNER_A) refuse('FORM_101_SIGNER', 'signing in the app waits for the Tax Authority: turn FORM_101_SIGNER_A on first');
  if (config.FORM_101 && config.FORM_101_SIGNER === 'upload' && config.NODE_ENV === 'production' && !/BEGIN CERTIFICATE/.test(config.FORM_101_TRUST_ANCHORS ?? '')) refuse('FORM_101_TRUST_ANCHORS', 'uploaded signatures are checked against the licensed CAs: set their PEM bundle');
  if (config.PAYROLL && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') && !config.PAYROLL_PII_KEY) {
    refuse('PAYROLL_PII_KEY', `employees' ID numbers need their own key on ${config.NODE_ENV}`);
  }
  for (const previous of previousSealKeys(config.TWO_FACTOR_SEAL_KEY_PREVIOUS)) {
    if (previous.length < 32 || PLACEHOLDER_SECRET.test(previous)) refuse('TWO_FACTOR_SEAL_KEY_PREVIOUS', 'each earlier key must be a real secret of at least 32 characters (openssl rand -hex 32), comma separated');
    if (previous === config.TWO_FACTOR_SEAL_KEY) refuse('TWO_FACTOR_SEAL_KEY_PREVIOUS', 'lists the current key; it holds only the earlier ones');
  }
  // MUT-872: the rate-limit store is both or neither; a deployed server refuses to start without it.
  if (Boolean(config.UPSTASH_REDIS_REST_URL) !== Boolean(config.UPSTASH_REDIS_REST_TOKEN)) {
    refuse(config.UPSTASH_REDIS_REST_URL ? 'UPSTASH_REDIS_REST_TOKEN' : 'UPSTASH_REDIS_REST_URL', 'set both UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN, or neither');
  }
  if ((config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') && !config.UPSTASH_REDIS_REST_URL) {
    refuse('UPSTASH_REDIS_REST_URL', `rate limits are shared across instances on ${config.NODE_ENV}; set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN`);
  }
  if ((config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') && !config.TWO_FACTOR_SEAL_KEY) {
    refuse('TWO_FACTOR_SEAL_KEY', `two-step sign-in secrets need their own key on ${config.NODE_ENV}`);
  }
  if (config.QA_READ_DELAY_MS !== undefined && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging')) {
    refuse('QA_READ_DELAY_MS', `the read delay is for the dev server and local QA only, never ${config.NODE_ENV}`);
  }
  // MUT-1073: inbound mail is parsed in a Cloud Task on a deployed server, never in the webhook's process.
  if (config.EMAIL_RECEIPTS && config.INBOUND_HMAC_SECRET && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') && !config.READ_QUEUE) {
    refuse('READ_QUEUE', `inbound mail on ${config.NODE_ENV} is filed through Cloud Tasks; in-process filing is for the dev server and local QA only`);
  }
  if (config.READ_QUEUE) {
    for (const name of ['API_ORIGIN', 'READ_INVOKER_SA'] as const) if (!config[name]) refuse(name, 'READ_QUEUE needs it: read tasks POST to API_ORIGIN with an OIDC token for READ_INVOKER_SA');
  }
}

/** MUT-1886: the registration certificate number is still the placeholder while the Tax Authority's production connection is on. */
export const UNREGISTERED_SOFTWARE_NUMBER = '00000000';
export function registrationNumberWarning(config: Pick<Config, 'TAX_AUTHORITY_ENV' | 'UNIFORM_FILE_REGISTRATION_NUMBER'>): string | undefined {
  if (config.TAX_AUTHORITY_ENV !== 'production' || config.UNIFORM_FILE_REGISTRATION_NUMBER !== UNREGISTERED_SOFTWARE_NUMBER) return undefined;
  return 'UNIFORM_FILE_REGISTRATION_NUMBER is 00000000 while TAX_AUTHORITY_ENV=production: set the certificate number when it arrives (A000 1006)';
}

/** MUT-441 (R8): the read job's audience; unset = the API's own origin. */
export function readOidcAudience(config: Pick<Config, 'READ_OIDC_AUDIENCE' | 'API_ORIGIN'>): string | undefined {
  return config.READ_OIDC_AUDIENCE ?? config.API_ORIGIN;
}

/** MUT-367 (D3): the fixture would let anyone choose their own verdict, so production always asks DNS and RDAP. */
function domainChecker(config: z.infer<typeof envSchema>): 'dns' | 'fixture' {
  const production = config.NODE_ENV === 'production';
  if (production && config.EMAIL_DOMAIN_CHECKER === 'fixture') {
    throw new ConfigError('Invalid configuration:\n  EMAIL_DOMAIN_CHECKER: the fixture checker is for tests and QA; production checks real domains (dns)');
  }
  return config.EMAIL_DOMAIN_CHECKER ?? (production ? 'dns' : 'fixture');
}

/**
 * MUT-366 (D7, review #6): a server that really mails links (MAILER=resend, any environment) or opens signup in
 * production must name its secret, and production never takes a test secret, which would let every bot through.
 * Development and tests fall back to the always-pass test secret.
 */
function turnstileSecret(config: z.infer<typeof envSchema>): string | undefined {
  const secret = config.TURNSTILE_SECRET;
  const production = config.NODE_ENV === 'production';
  if (production && secret && isTurnstileTestSecret(secret)) {
    throw new ConfigError('Invalid configuration:\n  TURNSTILE_SECRET: a Cloudflare test secret would let every request through in production');
  }
  const mailsLinks = config.MAILER === 'resend' || (production && (config.MAILER !== 'noop' || config.SELF_SIGNUP_ENABLED));
  if (!secret && mailsLinks) {
    throw new ConfigError('Invalid configuration:\n  TURNSTILE_SECRET: signup and recovery mail links, so a server that sends mail needs the Turnstile secret');
  }
  return secret ?? (production ? undefined : TURNSTILE_TEST_SECRETS.pass);
}

/** The server package directory (config.ts sits in src/ or dist/, one level below it). */
const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * MUT-396: the storage refusals. The local driver serves files to anyone holding a URL from a server whose secret
 * is the session pepper, with no lifecycle rules: never on a deployed service.
 */
function attachmentsConfig(config: z.infer<typeof envSchema>): { ATTACHMENTS_DIR: string } {
  const refuse = (why: string): never => {
    throw new ConfigError(`Invalid configuration:\n  ATTACHMENTS_DRIVER: ${why}`);
  };
  if (config.ATTACHMENTS_DRIVER === 'local') {
    if (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging') refuse(`local storage is for the dev server and local QA only, never ${config.NODE_ENV}`);
    if (config.ATTACHMENTS_BUCKET) refuse('local with ATTACHMENTS_BUCKET set is ambiguous; unset one of them');
  }
  if (config.ATTACHMENTS_DRIVER === 'gcs' && !config.ATTACHMENTS_BUCKET) refuse('gcs needs ATTACHMENTS_BUCKET');
  // MUT-56 (D4): on a deployed service a bucket with no scanner would serve unchecked files, or nothing at all: refuse to start.
  if (config.ATTACHMENT_SCAN && config.ATTACHMENTS_BUCKET && (config.NODE_ENV === 'production' || config.NODE_ENV === 'staging')) {
    if (!config.SCANNER_URL) throw new ConfigError('Invalid configuration:\n  SCANNER_URL: ATTACHMENTS_BUCKET needs the scanner (MUT-56); no file is served unscanned');
    if (!config.QUARANTINE_BUCKET) throw new ConfigError('Invalid configuration:\n  QUARANTINE_BUCKET: ATTACHMENTS_BUCKET needs the quarantine bucket (MUT-56)');
  }
  return { ATTACHMENTS_DIR: isAbsolute(config.ATTACHMENTS_DIR) ? config.ATTACHMENTS_DIR : resolve(SERVER_DIR, config.ATTACHMENTS_DIR) };
}

/** MUT-359: the mail refusals (ticket, D7, D14, D18, D20) and the caps' defaults. */
/** MUT-468: `https://host[:port]` exactly, lower-case as the URL parser writes it; anything else (or unparsable) is false. */
function isHttpsOrigin(value: string): boolean {
  try {
    return value.startsWith('https://') && new URL(value).origin === value;
  } catch {
    return false;
  }
}

function mailConfig(config: z.infer<typeof envSchema>): { MAIL_DAILY_CAP: number; MAIL_SECURITY_RESERVE: number } {
  const refuse = (name: string, why: string): never => {
    throw new ConfigError(`Invalid configuration:\n  ${name}: ${why}`);
  };
  if (config.MAILER === 'noop' && config.SELF_SIGNUP_ENABLED) refuse('SELF_SIGNUP_ENABLED', 'signup mails a link, so it needs a MAILER other than noop');
  if (config.NODE_ENV === 'production' && (config.MAILER === 'log' || config.MAILER === 'memory')) {
    refuse('MAILER', `${config.MAILER} is for development and tests only: in production it would ${config.MAILER === 'log' ? 'write setup links into the logs' : 'keep mail in memory and send nothing'}`);
  }
  // MUT-1436: SMS rides the document send, and the real provider needs its url, key and receipt secret.
  if (config.DOCUMENT_SMS) {
    if (!config.DOCUMENT_SEND) refuse('DOCUMENT_SMS', 'sending by SMS needs DOCUMENT_SEND');
    if (config.SMS_PROVIDER === 'http') for (const name of ['SMS_PROVIDER_URL', 'SMS_PROVIDER_API_KEY', 'SMS_DLR_SECRET'] as const) if (config[name] === undefined) refuse(name, 'SMS_PROVIDER=http needs it');
    if (config.NODE_ENV === 'production' && config.SMS_PROVIDER !== 'http') refuse('SMS_PROVIDER', `${config.SMS_PROVIDER} is for development and tests only: in production it would send no text`);
  }
  if (config.MAILER === 'resend') {
    for (const name of RESEND_REQUIRED) if (config[name] === undefined) refuse(name, 'MAILER=resend needs it');
  }
  // MUT-468: the mail art is served by the portal; without its origin every production mail would go out without it,
  // and anything but an https origin would point every mail at broken or mixed-content pictures.
  if (config.NODE_ENV === 'production' && config.MAILER === 'resend' && !(config.PORTAL_ORIGIN && isHttpsOrigin(config.PORTAL_ORIGIN))) {
    refuse('PORTAL_ORIGIN', 'production mail needs an https origin with no path: the mail art is served from <PORTAL_ORIGIN>/mail/v<N>');
  }
  if (config.RESEND_WEBHOOK_SECRET && !config.MAIL_FROM_ADDRESS) refuse('MAIL_FROM_ADDRESS', 'the Resend webhook keeps only events sent from this address\'s domain, so it needs it');
  for (const name of ['MAIL_FROM_ADDRESS', 'MAIL_REPLY_TO'] as const) {
    const address = config[name];
    if (address && isUnownedDomain(address)) refuse(name, `${address.split('@')[1]} is not a domain we own; mail there reaches whoever registers it`);
  }
  const daily = config.MAIL_DAILY_CAP ?? DEFAULT_MAIL_DAILY_CAP;
  // 10 % rounded up, but never the whole cap: a cap of 1 leaves no reserve rather than refusing to start.
  const reserve = config.MAIL_SECURITY_RESERVE ?? Math.min(Math.ceil(daily / 10), daily - 1);
  if (reserve >= daily) refuse('MAIL_SECURITY_RESERVE', `must be below MAIL_DAILY_CAP (${reserve} >= ${daily})`);
  return { MAIL_DAILY_CAP: daily, MAIL_SECURITY_RESERVE: reserve };
}

function isBareHttpsOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value.replace(/\/$/, '');
  } catch {
    return false;
  }
}
