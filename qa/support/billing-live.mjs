#!/usr/bin/env node
/**
 * MUT-362 (eng review D8 B): the `portal-live` QA app. Settings › Billing against a real dev API and Stripe's real
 * hosted pages in the Mutaba3a sandbox, so release-QA can pay with a test card and cancel in the Customer Portal.
 *
 *   1. the sandbox key from the Keychain (service release-kit, account barmajiyat/MUTABA3A_STRIPE_SANDBOX_KEY);
 *      a test key only, never printed, never written to disk;
 *   2. a QA database on the test Postgres (`mutaba3a-test-pg`), migrated;
 *   3. the sandbox catalog (MUT-708, three plans since MUT-701): the Solo, Business and Firm products (metadata tier and
 *      mtb3a_plan) and their twelve list prices by lookup key ({plan}_list_{monthly,yearly}_{ils,usd}, the amounts of
 *      server/src/scripts/stripe-plans.ts PLAN_SPEC, checked by a server test), VAT-exclusive; plus the LEGACY Freelancer
 *      product and its four list prices (₪29 / $9, MUT-529), which the Freelancer-flow specs still buy until MUT-707
 *      has moved everyone. A key on another amount moves by lookup-key transfer. The sandbox key only: a live key is
 *      refused (`sandboxKey`), and nothing here ever writes to live Stripe. The Customer Portal's default
 *      configuration must already exist (pilot-runbook §1.7 step 3a);
 *   4. `stripe listen` forwarding to the API, for the webhook secret; the CLI gets the same sandbox key through
 *      STRIPE_API_KEY (never argv), so its own `stripe login`, which expires, is not needed;
 *   5. the API on 127.0.0.1:8790 and the portal (`vite --mode hosted`) on 127.0.0.1:5176, proxying /v1 to it.
 *
 * It writes qa/.state/portal-live.json (origins and the QA admin token, no Stripe key) for the specs, and stops
 * everything it started on SIGINT/SIGTERM. Ports 8787-8789 belong to other sessions' dev APIs.
 *
 * MUT-525 (eng review R3, R6): the launch offer's coupon belongs to this run alone. The API gets a per-run coupon id
 * (BILLING_OFFER_COUPON_ID, which a test server reads uncached) that exists in the sandbox only while a launch-offer
 * spec has made it, so the other flows see no offer; it is deleted when the env stops. `--catalog-only` also makes
 * one such coupon and prints its id, for trying the offer by hand against a dev API.
 *
 * MUT-532: the stay offer's coupon is this run's too (BILLING_STAY_COUPON_ID, 50% off 2 months on the Freelancer
 * product), made when the env starts and deleted when it stops. The sandbox Customer Portal's cancel is turned off, as
 * live's is after the web release (pilot-runbook 3a): cancelling is MTB3A's own flow.
 *
 * MUT-534: the come-back coupons are this run's too (BILLING_COMEBACK_COUPON_ID_ILS/_USD, ₪20 and $6 off once), made and deleted likewise.
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPortFree } from './port-check.mjs';
import { ensureServerDeps } from './server-deps.mjs';

/** QA_LIVE_API_PORT moves it when another session's dev API holds 8790 (release QA, 2026-11-13). */
export const API_PORT = Number(process.env.QA_LIVE_API_PORT ?? 8790);
/** QA_LIVE_PORTAL_PORT and QA_LIVE_DB move the portal and the database off another session's live run. */
export const PORTAL_PORT = Number(process.env.QA_LIVE_PORTAL_PORT ?? 5176);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const API_ORIGIN = `http://127.0.0.1:${API_PORT}`;
const PORTAL_ORIGIN = `http://127.0.0.1:${PORTAL_PORT}`;
const DB_NAME = process.env.QA_LIVE_DB ?? 'mutaba3a_qa_billing';
// A Postgres installed on the machine can hold localhost:54329 ahead of the test container: the override reaches the
// container by another address, so the API and the specs' `docker exec psql` see the same database.
const DATABASE_URL = `${process.env.QA_BILLING_DB_URL_BASE ?? 'postgresql://mutaba3a:mutaba3a@localhost:54329'}/${DB_NAME}`;
/**
 * MUT-1299: the API's Prisma pool, capped so two QA kits (this one and the phone's floor servers) share
 * mutaba3a-test-pg's connections. Prisma's default is about 23 here. Migrations keep the bare URL.
 */
const QA_DB_POOL_SIZE = Number(process.env.QA_DB_POOL_SIZE ?? 5);
const API_DATABASE_URL = `${DATABASE_URL}?connection_limit=${QA_DB_POOL_SIZE}`;
// Local QA-only values, not secrets: the API runs on loopback for the length of a QA run.
const ADMIN_TOKEN = 'qa-portal-live-admin-token-0123456789abcdef';
const PEPPER = 'qa-portal-live-session-pepper-0123456789abcdef';
const KEYCHAIN_ACCOUNT = 'barmajiyat/MUTABA3A_STRIPE_SANDBOX_KEY';

/**
 * The plans' list prices (Basel, 2026-11-22 ₪39 / ₪89 / ₪249 and 2026-11-26 $12 / $27 / $75; a year is ten months),
 * VAT-exclusive, under the keys the server reads (`{plan}_list_{monthly,yearly}_{ils,usd}`). They mirror PLAN_SPEC in
 * server/src/scripts/stripe-plans.ts, the only place the amounts are written; a server test fails when they drift.
 */
const PLAN_AMOUNTS = {
  solo: { ils: 3900, usd: 1200 },
  business: { ils: 8900, usd: 2700 },
  firm: { ils: 24900, usd: 7500 },
};
/** The QA sandbox's own product per plan (a plan's `mtb3a_plan` metadata, as billing:plans tags the live ones). */
/** MUT-2630: `solo`, sold per business, costs eleven months a year. */
const SOLO_YEAR = { ils: 42900, usd: 13200 };
export const PLAN_PRODUCT_IDS = { solo: 'mutaba3a_qa_solo', business: 'mutaba3a_qa_business', firm: 'mutaba3a_qa_firm' };
/** LEGACY (MUT-707 retires it): the single Freelancer product, still bought by the Freelancer-flow specs. */
const LEGACY_PRODUCT_ID = 'mutaba3a_qa_freelancer';

export const PRICES = [
  ...Object.entries(PLAN_AMOUNTS).flatMap(([plan, amounts]) =>
    ['ils', 'usd'].flatMap((currency) => [
      { lookup_key: `${plan}_list_monthly_${currency}`, currency, unit_amount: amounts[currency], interval: 'month', product: PLAN_PRODUCT_IDS[plan], plan },
      { lookup_key: `${plan}_list_yearly_${currency}`, currency, unit_amount: plan === 'solo' ? SOLO_YEAR[currency] : amounts[currency] * 10, interval: 'year', product: PLAN_PRODUCT_IDS[plan], plan },
    ]),
  ),
  // LEGACY Freelancer list (₪29 / $9, MUT-529, ADR-235): kept until MUT-707 has moved every subscription.
  { lookup_key: 'freelancer_list_monthly_ils', currency: 'ils', unit_amount: 2900, interval: 'month', product: LEGACY_PRODUCT_ID },
  { lookup_key: 'freelancer_list_yearly_ils', currency: 'ils', unit_amount: 29000, interval: 'year', product: LEGACY_PRODUCT_ID },
  { lookup_key: 'freelancer_list_monthly_usd', currency: 'usd', unit_amount: 900, interval: 'month', product: LEGACY_PRODUCT_ID },
  { lookup_key: 'freelancer_list_yearly_usd', currency: 'usd', unit_amount: 9000, interval: 'year', product: LEGACY_PRODUCT_ID },
  // The founder prices (MUT-530): pilot only, never sold through Checkout; kept here so the sandbox matches live.
  { lookup_key: 'freelancer_founder_monthly_ils', currency: 'ils', unit_amount: 2100, interval: 'month', product: LEGACY_PRODUCT_ID },
  { lookup_key: 'freelancer_founder_yearly_ils', currency: 'ils', unit_amount: 21000, interval: 'year', product: LEGACY_PRODUCT_ID },
  { lookup_key: 'freelancer_founder_monthly_usd', currency: 'usd', unit_amount: 600, interval: 'month', product: LEGACY_PRODUCT_ID },
  { lookup_key: 'freelancer_founder_yearly_usd', currency: 'usd', unit_amount: 6000, interval: 'year', product: LEGACY_PRODUCT_ID },
];
/** Every product an offer coupon covers: the three plans, and the legacy Freelancer product the old specs buy. */
const COUPON_PRODUCT_IDS = [...Object.values(PLAN_PRODUCT_IDS), LEGACY_PRODUCT_ID];
/** Stripe's `applies_to[products][n]` parameters for the offer coupons. */
const appliesTo = () => Object.fromEntries(COUPON_PRODUCT_IDS.map((id, i) => [`applies_to[products][${i}]`, id]));
/**
 * MUT-703 (§3.2): a coupon makes an offer on a plan only if every product it covers sits inside that offer entry's plans'
 * products. The stay and come-back specs buy the legacy Freelancer plan, whose entries cover its product alone, so their
 * run coupons name that product only (the three-plan list above would be refused: no stay step, no come-back mail).
 */
const appliesToLegacy = () => ({ 'applies_to[products][0]': LEGACY_PRODUCT_ID });
/** MUT-525: this run's launch coupon id; another session's run, sharing the sandbox, never sees it. */
export const OFFER_COUPON_ID = `qa_launch_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const DAY_S = 24 * 60 * 60;
/** MUT-532: this run's stay coupon id. */
export const STAY_COUPON_ID = `qa_stay_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** MUT-532 (D11): the stay coupon as billing:plans makes it live: 50% off the next 2 invoices, on the plans' products, no end. */
export async function ensureStayCoupon(key, id = STAY_COUPON_ID) {
  const existing = await stripe(key, 'GET', `coupons/${id}`);
  if (existing.status !== 404) return existing.json;
  const params = { id, name: 'Stay offer · عرض البقاء', percent_off: '50', duration: 'repeating', duration_in_months: '2', ...appliesToLegacy() };
  return (await stripe(key, 'POST', 'coupons', params)).json;
}

/** MUT-534: this run's come-back coupon ids, one per currency (Checkout takes an amount off only in its coupon's currency). */
const COMEBACK_RUN = `qa_back_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
export const COMEBACK_COUPON_IDS = { ILS: `${COMEBACK_RUN}_ils`, USD: `${COMEBACK_RUN}_usd` };

/** MUT-534 (D8): the come-back coupons as the runbook makes them live: ₪20 and $6 off the first invoice, on the plans' products. */
export async function ensureComebackCoupons(key, ids = COMEBACK_COUPON_IDS) {
  for (const [currency, id, amount] of [['ils', ids.ILS, '2000'], ['usd', ids.USD, '600']]) {
    const existing = await stripe(key, 'GET', `coupons/${id}`);
    if (existing.status !== 404) continue;
    await stripe(key, 'POST', 'coupons', { id, name: 'Welcome back · عرض العودة', amount_off: amount, currency, duration: 'once', ...appliesToLegacy() });
  }
}

/**
 * MUT-525 (D1, DD12b): the launch coupon as billing:plans makes it live: 50% once, on the plans' products,
 * redeemable until `redeemBy` (unix seconds; the offer shown ends an hour before it).
 */
export function offerCouponParams(id, redeemBy) {
  return {
    id,
    name: 'Launch offer · عرض الإطلاق',
    percent_off: '50',
    duration: 'once',
    ...appliesTo(),
    redeem_by: String(redeemBy),
  };
}

export async function ensureOfferCoupon(key, id = OFFER_COUPON_ID, redeemBy = Math.floor(Date.now() / 1000) + 3 * DAY_S) {
  const existing = await stripe(key, 'GET', `coupons/${id}`);
  if (existing.status !== 404) return existing.json;
  return (await stripe(key, 'POST', 'coupons', offerCouponParams(id, redeemBy))).json;
}

export async function deleteOfferCoupon(key, id = OFFER_COUPON_ID) {
  await stripe(key, 'DELETE', `coupons/${id}`);
}
/** HANDLED_EVENT_TYPES in server/src/billing/stripe/sync.ts. */
const EVENTS = [
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
  'invoice.paid',
  'invoice.payment_failed',
  'customer.updated',
  // MUT-581: refunds and disputes on the paid-invoice mirror.
  'charge.refunded',
  'charge.dispute.created',
];

export function sandboxKey() {
  let key;
  try {
    key = execFileSync('security', ['find-generic-password', '-s', 'release-kit', '-a', KEYCHAIN_ACCOUNT, '-w'], { encoding: 'utf8' }).trim();
  } catch {
    throw new Error(`No Stripe sandbox key in the Keychain (service release-kit, account ${KEYCHAIN_ACCOUNT}). Basel adds it; see .claude/designs/mut-362-self-service-billing.md §6.`);
  }
  if (!/^(sk|rk)_test_/.test(key)) throw new Error('The Keychain entry is not a Stripe test key (sk_test_ or rk_test_); QA never runs on a live key.');
  return key;
}

async function stripe(key, method, endpoint, params) {
  const body = params ? new URLSearchParams(params).toString() : undefined;
  const url = `https://api.stripe.com/v1/${endpoint}${method === 'GET' && body ? `?${body}` : ''}`;
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/x-www-form-urlencoded' },
    ...(method === 'GET' ? {} : { body }),
  });
  const json = await res.json();
  if (!res.ok && res.status !== 404) throw new Error(`Stripe ${method} /v1/${endpoint}: ${res.status} ${json.error?.code ?? ''} ${json.error?.message ?? ''}`);
  return { status: res.status, json };
}

/** A price already under its key is right only at the wanted amount, currency, interval and product, VAT-exclusive. */
export function priceMatches(listed, wanted) {
  const product = typeof listed.product === 'string' ? listed.product : listed.product?.id;
  return (
    listed.unit_amount === wanted.unit_amount &&
    listed.currency === wanted.currency &&
    listed.recurring?.interval === wanted.interval &&
    listed.tax_behavior === 'exclusive' &&
    product === wanted.product
  );
}

/**
 * MUT-2631: the names Stripe's page shows, the same as PLAN_SPEC's (server/src/scripts/stripe-plans.ts), so
 * `billing:plans --apply` on the sandbox and this run never rename a product back and forth. `solo` is sold as Pro.
 */
const PLAN_PRODUCT_NAMES = { solo: 'MTB3A Pro · متابعة احترافي', business: 'MTB3A Business · متابعة تجاري', firm: 'MTB3A Firm · متابعة مؤسسة' };

/** The products this run needs, with their names and metadata (the plans as billing:plans tags them). */
export const PRODUCTS = [
  ...Object.entries(PLAN_PRODUCT_IDS).map(([plan, id]) => ({ id, name: PLAN_PRODUCT_NAMES[plan], metadata: { tier: plan, mtb3a_plan: plan } })),
  { id: LEGACY_PRODUCT_ID, name: 'Freelancer (QA, legacy)', metadata: { tier: 'freelancer' } },
];

export async function ensureCatalog(key) {
  for (const product of PRODUCTS) {
    const found = await stripe(key, 'GET', `products/${product.id}`);
    if (found.status === 404) {
      await stripe(key, 'POST', 'products', { id: product.id, name: product.name, ...Object.fromEntries(Object.entries(product.metadata).map(([k, v]) => [`metadata[${k}]`, v])) });
    } else if (found.json.name !== product.name) {
      await stripe(key, 'POST', `products/${product.id}`, { name: product.name });
    }
  }
  // Stripe lists at most 10 lookup keys at a time.
  const byKey = new Map();
  for (let i = 0; i < PRICES.length; i += 10) {
    const query = new URLSearchParams({ active: 'true', limit: '10' });
    for (const p of PRICES.slice(i, i + 10)) query.append('lookup_keys[]', p.lookup_key);
    const listed = await fetch(`https://api.stripe.com/v1/prices?${query}`, { headers: { authorization: `Bearer ${key}` } }).then((r) => r.json());
    for (const p of listed.data ?? []) byKey.set(p.lookup_key, p);
  }
  for (const wanted of PRICES) {
    const current = byKey.get(wanted.lookup_key);
    if (current && priceMatches(current, wanted)) continue;
    // Missing, or at another amount or on another product: a new price takes the key over (MUT-418, D12).
    const made = await stripe(key, 'POST', 'prices', {
      product: wanted.product,
      currency: wanted.currency,
      unit_amount: String(wanted.unit_amount),
      'recurring[interval]': wanted.interval,
      lookup_key: wanted.lookup_key,
      transfer_lookup_key: 'true',
      tax_behavior: 'exclusive',
    });
    console.log(`[portal-live] ${wanted.lookup_key} → ${made.json.id} (${wanted.unit_amount} ${wanted.currency}${current ? `, was ${current.id} at ${current.unit_amount}` : ''})`);
  }
  const portal = await stripe(key, 'GET', 'billing_portal/configurations', { is_default: 'true', limit: '1' });
  const config = portal.json.data?.[0];
  if (!config) {
    throw new Error('The sandbox has no default Customer Portal configuration: save Settings › Billing › Customer portal once in the sandbox dashboard (pilot-runbook §1.7 step 3a).');
  }
  // MUT-532 (D8): cancelling is MTB3A's own flow; the portal keeps the card, invoices and the business details.
  if (config.features?.subscription_cancel?.enabled) {
    await stripe(key, 'POST', `billing_portal/configurations/${config.id}`, { 'features[subscription_cancel][enabled]': 'false' });
    console.log('[portal-live] the sandbox Customer Portal no longer cancels (MUT-532)');
  }
}

function ensureDatabase() {
  try {
    execFileSync('docker', ['exec', 'mutaba3a-test-pg', 'createdb', '-U', 'mutaba3a', DB_NAME], { stdio: 'ignore' });
  } catch {
    // Already there: migrate deploy below brings it up to date.
  }
  ensureServerDeps(ROOT); // MUT-498: a fresh worktree has no server/ install and a stale Prisma client
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: path.join(ROOT, 'server'), env: { ...process.env, DATABASE_URL }, stdio: 'inherit' });
}

/** A shell that exports APPLE_TEAM_ID for fastlane would half-set the API's app association, which it refuses. */
const APP_ASSOCIATION_VARS = ['APPLE_TEAM_ID', 'APPLE_BUNDLE_ID', 'ANDROID_PACKAGE_NAME', 'ANDROID_SHA256_FINGERPRINTS'];
const withoutAppAssociation = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !APP_ASSOCIATION_VARS.includes(name)));

/** The Stripe CLI's environment: the sandbox key in STRIPE_API_KEY, which the CLI prefers to its saved login. */
const stripeCliEnv = (key) => ({ ...process.env, STRIPE_API_KEY: key });

function webhookSecret(key) {
  const secret = execFileSync('stripe', ['listen', '--print-secret'], { encoding: 'utf8', env: stripeCliEnv(key) }).trim();
  if (!/^whsec_/.test(secret)) throw new Error('`stripe listen --print-secret` gave no signing secret for the sandbox key.');
  return secret;
}

/** `node qa/support/billing-live.mjs --catalog-only`: set the sandbox catalog and stop (MUT-418's one-time price move). */
const CATALOG_ONLY = process.argv.includes('--catalog-only');

async function main() {
  const key = sandboxKey();
  if (CATALOG_ONLY) {
    await ensureCatalog(key);
    const coupon = await ensureOfferCoupon(key);
    console.log(`[portal-live] launch coupon ${coupon.id} (50% once, until ${new Date(coupon.redeem_by * 1000).toISOString()}); set BILLING_OFFER_COUPON_ID=${coupon.id} on a dev API to try it, and delete it after`);
    return;
  }
  await assertPortFree(API_PORT, 'portal-live');
  ensureDatabase();
  await ensureCatalog(key);
  await ensureStayCoupon(key);
  await ensureComebackCoupons(key);
  const whsec = webhookSecret(key);

  const children = [];
  const run = (cmd, args, options) => {
    const child = spawn(cmd, args, { stdio: 'inherit', ...options });
    children.push(child);
    child.on('exit', (code) => {
      if (!stopping) {
        console.error(`[portal-live] ${cmd} ${args[0]} exited (${code}); stopping the env`);
        stop(1);
      }
    });
    return child;
  };
  let stopping = false;
  const stop = (code = 0) => {
    stopping = true;
    for (const child of children) child.kill('SIGTERM');
    // MUT-525: never leave this run's coupon in the shared sandbox.
    deleteOfferCoupon(key).catch(() => undefined);
    deleteOfferCoupon(key, STAY_COUPON_ID).catch(() => undefined);
    deleteOfferCoupon(key, COMEBACK_COUPON_IDS.ILS).catch(() => undefined);
    deleteOfferCoupon(key, COMEBACK_COUPON_IDS.USD).catch(() => undefined);
    setTimeout(() => process.exit(code), 1500).unref();
  };
  process.on('SIGINT', () => stop());
  process.on('SIGTERM', () => stop());

  run('stripe', ['listen', '--forward-to', `${API_ORIGIN}/v1/billing/stripe/webhook`, '--events', EVENTS.join(',')], { env: stripeCliEnv(key) });
  run('npm', ['--prefix', 'server', 'run', 'dev'], {
    cwd: ROOT,
    env: {
      ...withoutAppAssociation(process.env),
      // MUT-1950: `npm run dev` writes production's flags; the next release's go on top for QA.
      QA_NEXT_RELEASE: '1',
      NODE_ENV: 'development',
      // ADR-236: a QA API never reports, whatever the shell exports
      SENTRY_ENABLED: 'false',
      POSTHOG_ENABLED: 'false',
      PORT: String(API_PORT),
      // MUT-463: loopback only, so the committed admin token can't be used from the network.
      HOST: '127.0.0.1',
      DATABASE_URL: API_DATABASE_URL,
      MUTABA3A_ADMIN_TOKEN: ADMIN_TOKEN,
      API_KEY_ENVIRONMENT: 'test',
      SESSION_TOKEN_PEPPER: PEPPER,
      PORTAL_ORIGIN,
      STRIPE_SECRET_KEY: key,
      STRIPE_WEBHOOK_SECRET: whsec,
      // MUT-525 (R6): this run's own launch coupon id, read uncached; absent from Stripe until a spec makes it.
      BILLING_OFFER_COUPON_ID: OFFER_COUPON_ID,
      // MUT-532: this run's stay coupon, read uncached.
      BILLING_STAY_COUPON_ID: STAY_COUPON_ID,
      BILLING_COMEBACK_COUPON_ID_ILS: COMEBACK_COUPON_IDS.ILS,
      BILLING_COMEBACK_COUPON_ID_USD: COMEBACK_COUPON_IDS.USD,
      // MUT-418: the trial flows start at a real signup: the memory mailer (read through GET /admin/v1/dev-outbox), the
      // fixture domain checker (business.example opens at once) and the always-pass Turnstile test secret
      // (config.ts's development default). Each spec sends its own X-Forwarded-For, so the per-IP budget never adds up.
      MAILER: 'memory',
      // MUT-581: the partner program, so a referral's first paid invoice can be followed to PAYING.
      PARTNER_PROGRAM: 'true',
      SELF_SIGNUP_ENABLED: 'true',
      // MUT-2234: production.tfvars has DEVICE_SIGNUP_CAPTCHA on, which needs a secret; Cloudflare's always-pass test secret.
      TURNSTILE_SECRET: '1x0000000000000000000000000000000AA',
      // ADR-810: production.tfvars has barmajiyat_required on, which needs an identity project this stack doesn't have, so
      // the door is off here. It is covered by portal/barmajiyat-door.spec.ts (its own app and keys) and the server tests.
      // QA_BARMAJIYAT_REQUIRED=true turns it on, with IDENTITY_PROJECT_ID set in the shell.
      BARMAJIYAT_REQUIRED: process.env.QA_BARMAJIYAT_REQUIRED ?? 'false',
      // As production (production.tfvars): Starter on and Subscribe sells Solo, Business and Firm (MUT-702 Part B). The
      // Freelancer flows that still assume a trial are rewritten under MUT-1734.
      STARTER_PLAN: 'true',
      PLAN_CHECKOUT: 'true',
      // ADR-811: closed in production until Basel opens it; the payment flows here need it open.
      PAYMENTS_OPEN: 'true',
      EMAIL_DOMAIN_CHECKER: 'fixture',
      TRUSTED_PROXY_HOPS: '1',
      SIGNUP_RESPONSE_FLOOR_MS: '100',
      RECOVERY_RESPONSE_FLOOR_MS: '100',
    },
  });
  // Its own Vite cache (support/qa.vite.ts, MUT-440): the portal app's server runs at the same time
  run('npx', ['vite', '--config', 'qa/support/qa.vite.ts', '--mode', 'hosted', '--port', String(PORTAL_PORT), '--strictPort'], {
    cwd: ROOT,
    // ADR-236: telemetry off; no portal-live spec reads analytics or crash reports
    env: { ...process.env, QA_VITE_ROLE: 'portal-live', MUTABA3A_API_ORIGIN: API_ORIGIN, MUTABA3A_POSTHOG_KEY: 'phc_releaseQaDummyKeyNeverSent000000', SENTRY_ENABLED: 'false', POSTHOG_ENABLED: 'false' },
  });

  mkdirSync(path.join(ROOT, 'qa', '.state'), { recursive: true });
  writeFileSync(path.join(ROOT, 'qa', '.state', 'portal-live.json'), JSON.stringify({ apiOrigin: API_ORIGIN, portalOrigin: PORTAL_ORIGIN, adminToken: ADMIN_TOKEN, offerCouponId: OFFER_COUPON_ID, stayCouponId: STAY_COUPON_ID, comebackCouponIds: COMEBACK_COUPON_IDS }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(`[portal-live] ${err.message}`);
    process.exit(1);
  });
}
