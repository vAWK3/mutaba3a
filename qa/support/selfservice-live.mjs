#!/usr/bin/env node
/**
 * MUT-368 (D11): the `portal-selfservice` QA app. Signup, recovery and the review queue against a real dev API, with
 * no third-party call: the memory mailer (its outbox read through GET /admin/v1/dev-outbox), the fixture domain
 * checker (business.example, young.example, unverified.example, nomail.example; gmail.com is webmail and
 * mailinator.com disposable), Turnstile's published always-pass test secret, and short response floors.
 *
 *   1. a QA database of its own on the test Postgres (`mutaba3a-test-pg`), named per launch and migrated;
 *   2. the built portal (`vite build --mode hosted`), served by the API itself as production serves it, so the
 *      real PORTAL_CSP applies (review P1-4);
 *   3. the API listening on 127.0.0.1:8791 only (HOST, MUT-463) and reached at http://localhost:8791, which is also
 *      the portal's origin. The origin is `localhost`, not 127.0.0.1: MUT-115's passkey flows need a WebAuthn
 *      relying-party ID, and an IP address can't be one (WEBAUTHN_RP_ID=localhost here).
 *
 * MUT-441: the receipt-ocr sidecar (server/ocr/run_local.sh, no Docker) on 127.0.0.1:8792, and the API reading receipts
 * on it in process (SERVER_OCR, no READ_QUEUE) for people the specs grant `receipt_reading`, with the receipts library
 * on and QA_READ_DELAY_MS standing in for Cloud Tasks' dispatch, so the portal's "Reading…" state can be seen. Without
 * Tesseract on PATH the env still starts, reading off (`ocr: false` in the state file), and receipts.spec.ts says why.
 * MUT-1009/1010: with the sidecar, AI receipt reading runs too, on the fake model (RECEIPT_AI_FAKE), for opted-in people.
 *
 * Cloudflare's widget script is answered by the specs themselves (support/turnstile.ts), never fetched.
 * It writes qa/.state/portal-selfservice.json (origin, admin token, database name) for the specs, and drops the
 * database and stops the API (and the sidecar) on SIGINT/SIGTERM. Ports 8787-8790 belong to other sessions' dev APIs
 * and portal-live; 8090 to a developer's own sidecar.
 */
import { execFileSync, spawn } from 'node:child_process';
import { productionFlagsEnv } from './prod-flags.mjs';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertPortFree } from './port-check.mjs';
import { ensureServerDeps } from './server-deps.mjs';

/** QA_SELFSERVICE_API_PORT / QA_SELFSERVICE_OCR_PORT move them off another session's ports (qa.config.mjs reads the same). */
export const API_PORT = Number(process.env.QA_SELFSERVICE_API_PORT ?? 8791);
/** MUT-441: the QA sidecar's port (not run_local.sh's default 8090, which a developer's own sidecar may hold). */
const OCR_PORT = Number(process.env.QA_SELFSERVICE_OCR_PORT ?? 8792);
/**
 * MUT-596: the Malafat stub office (qa/stubs/malafat-oauth.mjs); shared with the phone's QA, booked through the
 * orchestrator. MALAFAT_STUB_PORT moves it when another run holds 3939 (support/malafat.ts reads the same).
 */
const MALAFAT_STUB_PORT = Number(process.env.MALAFAT_STUB_PORT ?? 3939);
const OCR_URL = `http://127.0.0.1:${OCR_PORT}`;
/** Loading RapidOCR's and Tesseract's models takes seconds; a first run also builds the venv. */
const OCR_READY_TIMEOUT_MS = 300_000;
/** MUT-441: how long an in-process read waits (QA_READ_DELAY_MS), long enough to see "Reading…" on the review page. */
const READ_DELAY_MS = 8_000;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** MUT-469: the available store listings, as Terraform hands them to the API. */
function storeLinkEnv() {
  const links = JSON.parse(readFileSync(path.join(ROOT, 'config', 'store-links.json'), 'utf8'));
  return {
    ...(links.ios?.available && links.ios.url ? { STORE_LINK_IOS: links.ios.url } : {}),
    ...(links.android?.available && links.android.url ? { STORE_LINK_ANDROID: links.android.url } : {}),
  };
}
const ORIGIN = `http://localhost:${API_PORT}`;
const PG_CONTAINER = 'mutaba3a-test-pg';
const DB_NAME = `mutaba3a_qa_selfservice_${process.pid}`;
const DATABASE_URL = process.env.QA_SELFSERVICE_DB_URL_BASE ? `${process.env.QA_SELFSERVICE_DB_URL_BASE}/${DB_NAME}` : `postgresql://mutaba3a:mutaba3a@localhost:54329/${DB_NAME}`;
/**
 * MUT-1299: the API's Prisma pool, capped so two QA kits (this one and the phone's floor servers) share
 * mutaba3a-test-pg's connections. Prisma's default is about 23 here. Migrations keep the bare URL.
 */
const QA_DB_POOL_SIZE = Number(process.env.QA_DB_POOL_SIZE ?? 5);
const API_DATABASE_URL = `${DATABASE_URL}?connection_limit=${QA_DB_POOL_SIZE}`;
const DIST = path.join(ROOT, 'qa', '.state', 'selfservice-dist');
const STATE = path.join(ROOT, 'qa', '.state', 'portal-selfservice.json');
const ATTACHMENTS = path.join(ROOT, 'qa', '.state', 'selfservice-attachments');
// Local QA-only values, not secrets: the API runs on loopback for the length of a QA run.
const ADMIN_TOKEN = 'qa-portal-selfservice-admin-token-0123456789';
const PEPPER = 'qa-portal-selfservice-session-pepper-0123456789';
/** MUT-460: where the operator digest goes (read through the outbox; the state file names it for the specs). */
const OPERATOR_DIGEST_ADDRESS = 'qa-operator-digest@business.example';

/** A shell that exports APPLE_TEAM_ID for fastlane would half-set the API's app association, which it refuses. */
const APP_ASSOCIATION_VARS = ['APPLE_TEAM_ID', 'APPLE_BUNDLE_ID', 'ANDROID_PACKAGE_NAME', 'ANDROID_SHA256_FINGERPRINTS'];
/** Anything mail- or signup-shaped in the operator's shell would change what the QA server does. */
/** MUT-441: the reader is this env's own (an in-process read on the QA sidecar), never a queue or a shell's sidecar. */
const RECEIPT_READING_VARS = ['RECEIPTS_LIBRARY', 'SERVER_OCR', 'OCR_URL', 'READ_QUEUE', 'API_ORIGIN', 'READ_INVOKER_SA', 'SWEEP_INVOKER_SA', 'READ_OIDC_AUDIENCE', 'QA_READ_DELAY_MS', 'RECEIPT_AI', 'RECEIPT_AI_FAKE'];
const SELF_SERVICE_VARS = ['WEBAUTHN_RP_ID', 'WEBAUTHN_ORIGINS', 'MAILER', 'TURNSTILE_SECRET', 'RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET', 'MAIL_FROM_ADDRESS', 'MAIL_REPLY_TO', 'SELF_SIGNUP_ENABLED', 'EMAIL_DOMAIN_CHECKER', 'OPERATOR_ALERT_EMAIL', 'OAUTH_DERIVE_KEY'];
const cleanEnv = (env) =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !APP_ASSOCIATION_VARS.includes(name) && !SELF_SERVICE_VARS.includes(name) && !RECEIPT_READING_VARS.includes(name)));

function psql(sql) {
  execFileSync('docker', ['exec', PG_CONTAINER, 'psql', '-U', 'mutaba3a', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: 'ignore' });
}

function createDatabase() {
  try {
    execFileSync('docker', ['exec', PG_CONTAINER, 'pg_isready', '-U', 'mutaba3a'], { stdio: 'ignore' });
  } catch {
    throw new Error(`The test Postgres container ${PG_CONTAINER} isn't running: start Docker and the container (server/README.md, test:db), then retry.`);
  }
  psql(`CREATE DATABASE ${DB_NAME}`);
  ensureServerDeps(ROOT); // MUT-498: a fresh worktree has no server/ install and a stale Prisma client
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], { cwd: path.join(ROOT, 'server'), env: { ...process.env, DATABASE_URL }, stdio: 'inherit' });
}

function dropDatabase() {
  try {
    psql(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`);
  } catch {
    console.error(`[portal-selfservice] could not drop ${DB_NAME}; drop it by hand`);
  }
}

function buildPortal() {
  rmSync(DIST, { recursive: true, force: true });
  // No PostHog key and no Sentry DSN: nothing leaves the machine. No Turnstile key: Cloudflare's always-pass test key.
  const env = { ...process.env };
  for (const name of ['MUTABA3A_POSTHOG_KEY', 'MUTABA3A_SENTRY_DSN', 'SENTRY_AUTH_TOKEN', 'MUTABA3A_TURNSTILE_SITE_KEY']) delete env[name];
  // ADR-236: and both tools forced off, so a key that slips in still sends nothing
  Object.assign(env, { SENTRY_ENABLED: 'false', POSTHOG_ENABLED: 'false' });
  // MUT-115: passkeys on this origin (the portal offers them only on a host under its RP ID).
  env.MUTABA3A_PASSKEY_RP_ID = 'localhost';
  execFileSync('npx', ['vite', 'build', '--mode', 'hosted', '--outDir', DIST, '--emptyOutDir'], { cwd: ROOT, env, stdio: 'inherit' });
}

function hasTesseract() {
  try {
    execFileSync('tesseract', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** MUT-441: the receipt-ocr sidecar, once its /healthz says the models are loaded; null when it can't run here. */
async function startOcr() {
  if (!hasTesseract()) {
    console.error('[portal-selfservice] tesseract is not on PATH (macOS: brew install tesseract): receipts are not read in this env');
    return null;
  }
  await assertPortFree(OCR_PORT, 'portal-selfservice receipt-ocr');
  const ocr = spawn('bash', [path.join(ROOT, 'server', 'ocr', 'run_local.sh')], { stdio: 'inherit', env: { ...process.env, PORT: String(OCR_PORT) } });
  const deadline = Date.now() + OCR_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (ocr.exitCode !== null) throw new Error(`the receipt-ocr sidecar exited (${ocr.exitCode}) before it was ready`);
    const ok = await fetch(`${OCR_URL}/healthz`).then((r) => r.ok, () => false);
    if (ok) return ocr;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  ocr.kill('SIGTERM');
  throw new Error(`the receipt-ocr sidecar wasn't ready within ${OCR_READY_TIMEOUT_MS / 1000} s`);
}

async function main() {
  await assertPortFree(API_PORT, 'portal-selfservice');
  buildPortal();
  createDatabase();
  const ocr = await startOcr();
  // MUT-596: the Malafat stub office the API signs people in with (MALAFAT_ORIGIN_TEMPLATE below).
  await assertPortFree(MALAFAT_STUB_PORT, 'portal-selfservice malafat-stub');
  const malafat = spawn('node', [path.join(ROOT, 'qa', 'stubs', 'malafat-oauth.mjs')], { stdio: 'inherit', env: { ...process.env, MALAFAT_STUB_PORT: String(MALAFAT_STUB_PORT) } });

  let stopping = false;
  // MUT-1950: production's flags plus the next release's sit under the explicit values below (the API layers them).
  const flagLayers = productionFlagsEnv();
  const api = spawn('npx', ['tsx', 'src/index.ts'], {
    cwd: path.join(ROOT, 'server'),
    stdio: 'inherit',
    env: {
      ...cleanEnv(process.env),
      ...flagLayers,
      NODE_ENV: 'development',
      // ADR-236: a QA API never reports, whatever the shell exports
      SENTRY_ENABLED: 'false',
      POSTHOG_ENABLED: 'false',
      PORT: String(API_PORT),
      // MUT-463: loopback only, so the committed admin token can't be used from the network. The origin stays
      // localhost (the passkey RP ID); browsers and Node fall back from ::1 to 127.0.0.1.
      HOST: '127.0.0.1',
      DATABASE_URL: API_DATABASE_URL,
      MUTABA3A_ADMIN_TOKEN: ADMIN_TOKEN,
      API_KEY_ENVIRONMENT: 'test',
      SESSION_TOKEN_PEPPER: PEPPER,
      PORTAL_ORIGIN: ORIGIN,
      PORTAL_DIST_DIR: DIST,
      // Every test sends its own X-Forwarded-For (qa.config.mjs clientIpHeader), so the per-IP budgets don't add up.
      TRUSTED_PROXY_HOPS: '1',
      MAILER: 'memory',
      // MUT-1104/MUT-1108 (ADR-388): the pilot's end (grace, stages, the mail series, Operator › Pilot ending). A revoke still ends a pilot at once, so the pilot flows' end scenario is unchanged.
      PILOT_END: 'true',
      // MUT-469: the welcome mail, with the store listings of config/store-links.json for its badges.
      WELCOME_MAIL: 'true',
      ...storeLinkEnv(),
      // MUT-1233: the monthly product-news mail and the job token its job route needs (qa/support/selfService.ts QA_JOB_TOKEN).
      PRODUCT_NEWS_MAIL: 'true',
      // MUT-2052: tagged links in campaign mail, and what they did (operator.spec.ts mail-measurement).
      MAIL_LINK_TRACKING: 'true',
      // MUT-2053: the weekly guide mail (weekly-guide.spec.ts); nobody is mailed until its order is approved in code (MUT-2055).
      WEEKLY_GUIDE_MAIL: 'true',
      // MUT-1374 (ADR-476): the support desk's person routes, mail and sweep (the job token above).
      SUPPORT_DESK_ENABLED: 'true',
      MUTABA3A_JOB_TOKEN: 'qa-selfservice-job-token-0123456789abcdef',
      SELF_SIGNUP_ENABLED: 'true',
      // MUT-2234: production.tfvars has DEVICE_SIGNUP_CAPTCHA on, which needs a secret; Cloudflare's always-pass test secret.
      TURNSTILE_SECRET: '1x0000000000000000000000000000000AA',
      // ADR-810: production.tfvars has barmajiyat_required on, which needs an identity project this stack doesn't have, so
      // the door is off here. It is covered by portal/barmajiyat-door.spec.ts (its own app and keys) and the server tests.
      // QA_BARMAJIYAT_REQUIRED=true turns it on, with IDENTITY_PROJECT_ID set in the shell.
      BARMAJIYAT_REQUIRED: process.env.QA_BARMAJIYAT_REQUIRED ?? 'false',
      // MUT-1578 (ADR-488): the business's details on, so the business step is followed by the transfer question (flows press Later).
      BUSINESS_DETAILS: 'true',
      // MUT-1481: several payment lines on a receipt (issuing-api.spec.ts split-cash-card).
      PAYMENT_LINES: 'true',
      EMAIL_DOMAIN_CHECKER: 'fixture',
      SIGNUP_RESPONSE_FLOOR_MS: '100',
      // MUT-460: the operator digest, whose link opens the portal's signups page (operator.spec.ts).
      OPERATOR_ALERT_EMAIL: OPERATOR_DIGEST_ADDRESS,
      RECOVERY_RESPONSE_FLOOR_MS: '100',
      // A tenth of people never get discovery moments (MUT-1232); here everyone does, so a flow about one is not a draw.
      MOMENTS_HOLDOUT_PCT: '0',
      // MUT-115: passkeys, checked by Chromium's virtual authenticator (support/passkeys.ts).
      WEBAUTHN_RP_ID: 'localhost',
      WEBAUTHN_ORIGINS: ORIGIN,
      // MUT-434: OAuth for MCP agents (connect.spec.ts), with PORTAL_ORIGIN above as the issuer.
      OAUTH_DERIVE_KEY: 'qa-portal-selfservice-oauth-derive-key-0123456789',
      // MUT-1158: connecting your own AI is on for everyone; each person's own switch is the only gate (connect.spec.ts).
      AGENT_ACCESS_FOR_ALL: 'true',
      // MUT-436: receipt uploads from an agent (mcp.spec.ts) PUT to the API's own /dev/attachments (MUT-396's local
      // driver, never in production); the folder goes with the env.
      ATTACHMENTS_DRIVER: 'local',
      ATTACHMENTS_DIR: ATTACHMENTS,
      // MUT-441: Expenses › Receipts, and the server reading what's uploaded there (receipts.spec.ts server-reading).
      RECEIPTS_LIBRARY: 'true',
      // MUT-559: accountant access (the portal's invite and client screens, MUT-561..563).
      ACCOUNTANT_ACCESS: 'true',
      // MUT-560: share links (the portal's link page and owner screens, MUT-561..563).
      SHARE_LINKS: 'true',
      // MUT-314: period downloads (the Excel report and receipts zip buttons, MUT-561..564).
      PERIOD_DOWNLOADS: 'true',
      // MUT-1815: accountant messages and their conversations, so the push-and-mail copy that names the sender is read from the outbox.
      ACCOUNTANT_MESSAGES: 'true',
      ACCOUNTANT_THREADS: 'true',
      // MUT-596: Sign in with Malafat against the QA stub office (qa/stubs/malafat-oauth.mjs, http://sader.lvh.me:3939).
      MALAFAT_SIGN_IN: 'true',
      MALAFAT_ORIGIN_TEMPLATE: `http://{slug}.lvh.me:${MALAFAT_STUB_PORT}`,
      // MUT-593/596: Malafat acting for a person (Connected apps); the stub is its confidential client, keys over http.
      MALAFAT_DELEGATION: 'true',
      OAUTH_CLIENT_LOCAL_HTTP: 'true',
      // MUT-727 (epic MUT-713): issuing on Malafat firms, for the flows that seed it (`node qa/stubs/malafat-seed.mjs --issuing`) and
      // only when asked: QA_MALAFAT_FIRM_ISSUING=true. INVOICING_FOR_ALL goes with it so the firm's Partner needs no grant.
      // The portal's QA runs against this API and the phone's QA reuses it; every other flow keeps both off.
      ...(process.env.QA_MALAFAT_FIRM_ISSUING === 'true' ? { MALAFAT_FIRM_ISSUING: 'true', INVOICING_FOR_ALL: 'true' } : {}),
      // MUT-2139: Your categories after Your business, and the Get started row, only when asked: QA_CATEGORY_SETUP=true (CATEGORY_SETUP is on in the release; the other flows keep the old path).
      // MUT-1391: what Claude sends for review (mcp.spec.ts send-for-review), only when asked: QA_AGENT_REVIEWS=true. It needs the OCR sidecar
      // (statements), and it turns To review and statements on, which the other flows are not written for.
      ...(process.env.QA_AGENT_REVIEWS === 'true' ? { BANK_STATEMENTS: 'true', REVIEW_INBOX: 'true', AGENT_REVIEWS: 'true' } : {}),
      ...(process.env.QA_CATEGORY_SETUP === 'true' ? { CATEGORY_SETUP: 'true' } : {}),
      // MUT-2420 (ADR-785): businesses outside Israel (outside-israel.spec.ts), only when asked: QA_CORE_INVOICING=true. It asks every new
      // business for its billing address, which the other flows are not written for while CORE_INVOICING is off in production.
      ...(process.env.QA_CORE_INVOICING === 'true' ? { CORE_INVOICING: 'true', BILLING_DETAILS_DUE: process.env.QA_BILLING_DETAILS_DUE ?? '2027-03-01' } : {}),
      // Switch rollout (Basel 2026-11-27, docs/operations/before-release.md): the production target, on here too.
      // INVOICING_FOR_ALL and ACCOUNTANT_PLAN stay off. TD-371: STARTER_PLAN and OPEN_SIGNUP are on, the flows that
      // expected the trial or a waiting sign-up re-specced for Starter (signup.create, signup.webmail-starter,
      // operator.signups-history, operator.step-up-passkey, mail.mail-directional-art, malafat-delegation).
      STARTER_PLAN: 'true',
      OPEN_SIGNUP: 'true',
      PLAN_CHECKOUT: 'true',
      // ADR-811: closed in production until Basel opens it; the payment flows here need it open.
      PAYMENTS_OPEN: process.env.QA_PAYMENTS_OPEN ?? 'true',
      PAID_BUSINESS_CAPS: 'true',
      PAID_HARD_CAPS: 'true',
      // MUT-1606/1578: on in production (business_details = true): Your business asks the transfer question.
      BUSINESS_DETAILS: 'true',
      TWO_FACTOR_ISSUING_GATE_ENABLED: 'true',
      ACCOUNTANT_PROVISIONING: 'true',
      // MUT-580 (ADR-374): the accountant partner program (dark in production until the partner pages ship).
      PARTNER_PROGRAM: 'true',
      // MUT-1187: repeated QA seeds and downloads don't trip the per-user invite and mint limits (config refuses both in production).
      QA_INVITE_RATE_PER_HOUR: '10000',
      QA_DOWNLOAD_MINT_PER_HOUR: '10000',
      DEVICE_SIGNUP: 'true',
      // MUT-1009/1010 (epic MUT-1006): AI receipt reading on the fake model (server/src/receipts/ai/fake-model.ts: never calls
      // out; config refuses it on production and staging). It needs SERVER_OCR, so it is on only with the sidecar. Only a
      // person who turned it on, on Solo, Business or Firm, is read with it (the gate, MUT-1013); for everyone else the
      // reads are the OCR's alone, as before. Anyone on those plans also sees You › App's switch and the review's offer.
      ...(ocr ? { SERVER_OCR: 'true', OCR_URL, RECEIPT_AI: 'true', RECEIPT_AI_FAKE: 'true', QA_READ_DELAY_MS: String(READ_DELAY_MS) } : {}),
    },
  });
  const stop = (code = 0) => {
    if (stopping) return;
    stopping = true;
    api.kill('SIGTERM');
    ocr?.kill('SIGTERM');
    malafat.kill('SIGTERM');
    setTimeout(() => {
      dropDatabase();
      rmSync(STATE, { force: true });
      rmSync(ATTACHMENTS, { recursive: true, force: true });
      process.exit(code);
    }, 500);
  };
  ocr?.on('exit', (code) => {
    if (!stopping) {
      console.error(`[portal-selfservice] the receipt-ocr sidecar exited (${code}); stopping the env`);
      stop(1);
    }
  });
  malafat.on('exit', (code) => {
    if (!stopping) {
      console.error(`[portal-selfservice] the Malafat stub exited (${code}); stopping the env`);
      stop(1);
    }
  });
  api.on('exit', (code) => {
    if (!stopping) {
      console.error(`[portal-selfservice] the API exited (${code}); stopping the env`);
      stop(1);
    }
  });
  process.on('SIGINT', () => stop());
  process.on('SIGTERM', () => stop());

  mkdirSync(path.dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ origin: ORIGIN, adminToken: ADMIN_TOKEN, database: DB_NAME, container: PG_CONTAINER, pepper: PEPPER, operatorDigest: OPERATOR_DIGEST_ADDRESS, ocr: Boolean(ocr), receiptAi: Boolean(ocr) }, null, 2));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error(`[portal-selfservice] ${err.message}`);
    dropDatabase();
    process.exit(1);
  });
}
