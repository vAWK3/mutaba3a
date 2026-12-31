import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';
import { CURRENT_TERMS } from '../../server/src/legal';
import { stepOf, totpAt } from '../../server/src/auth/totp';
import { mailOffToken } from '../../server/src/email/mail-off-token';
import { isoWeekOf } from '../../server/src/weekly-guide/week';

/**
 * MUT-368 (D11): helpers for the `portal-selfservice` specs. The env is started by support/selfservice-live.mjs:
 * the API serves the built portal on one origin, mails into its memory outbox, and judges domains from the fixture
 * table. These read the outbox, make operator accounts, decide reviews and age a link, all through the API's own
 * admin routes (and, for the age, the QA database).
 */

interface LiveState {
  origin: string;
  adminToken: string;
  database: string;
  container: string;
  /** MUT-2053: SESSION_TOKEN_PEPPER, to make the mail-off link a mail would carry. */
  pepper: string;
  /** MUT-460: OPERATOR_ALERT_EMAIL, the digest's address. */
  operatorDigest: string;
  /** MUT-441: the receipt-ocr sidecar runs and the API reads receipts on it (false without Tesseract on PATH). */
  ocr?: boolean;
  /** MUT-1009: AI receipt reading on the fake model (RECEIPT_AI_FAKE), on whenever the sidecar runs. */
  receiptAi?: boolean;
}

export interface Mail {
  to: string;
  /** MUT-893: the From header as sent (the display name RFC 2047 encoded when it is not ASCII). */
  from: string;
  template: string;
  locale: 'en' | 'ar';
  subject: string;
  text: string;
  html: string;
}

const STATE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.state', 'portal-selfservice.json');

export function liveState(): LiveState {
  return JSON.parse(fs.readFileSync(STATE, 'utf8')) as LiveState;
}

const admin = () => ({ 'x-admin-token': liveState().adminToken, 'content-type': 'application/json' });

/** A fresh address on `domain`, unique to this run (the fixture judges the domain, never the local part). */
export function address(label: string, domain = 'business.example'): string {
  return `qa-${label}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}@${domain}`;
}

export async function outbox(to: string): Promise<Mail[]> {
  const res = await fetch(`${liveState().origin}/admin/v1/dev-outbox?to=${encodeURIComponent(to)}`, { headers: admin() });
  expect(res.ok, `dev outbox ${res.status}`).toBe(true);
  return ((await res.json()) as { mails: Mail[] }).mails;
}

/** The newest mail to `to` from `template`, waiting a little for it (mail is sent inside the request). */
export async function mailTo(to: string, template: string): Promise<Mail> {
  let found: Mail | undefined;
  await expect
    .poll(async () => {
      found = (await outbox(to)).filter((m) => m.template === template).at(-1);
      return found?.template;
    }, { message: `a ${template} mail to ${to}`, timeout: 15_000 })
    .toBe(template);
  return found!;
}

/** The /setup#<token> link in a mail, as the person would click it, on the QA origin. */
export function setupLinkIn(mail: Mail): string {
  const link = mail.text.match(/https?:\/\/[^\s]+\/setup#[A-Za-z0-9_-]{43}/)?.[0];
  expect(link, `a setup link in the ${mail.template} mail`).toBeTruthy();
  return link!;
}

/**
 * An operator-created account (the pilot path): its setup link is NOT redeemed unless `password` is given.
 * MUT-527: `displayName` names the person (the account list's search matches it).
 */
export async function operatorAccount(email: string, locale: 'en' | 'ar', password?: string, displayName = 'Nour Haddad', options: { marketingEmail?: boolean } = {}): Promise<{ id: string; setupUrl: string }> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/admin/v1/users`, {
    method: 'POST',
    headers: admin(),
    body: JSON.stringify({ email, displayName, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale, ...(options.marketingEmail ? { marketingEmail: true } : {}) }),
  });
  expect(res.status, `create user ${await res.clone().text()}`).toBe(201);
  const created = (await res.json()) as { user: { id: string }; setupLink: { url: string } };
  if (password) await redeemSetupLink(created.setupLink.url, password);
  return { id: created.user.id, setupUrl: created.setupLink.url };
}

const rand255 = () => Math.floor(Math.random() * 254);

/** Sets a password through a /setup#<token> link, as the setup page does. */
export async function redeemSetupLink(url: string, password: string): Promise<void> {
  const { origin } = liveState();
  const token = new URL(url).hash.slice(1);
  const set = await fetch(`${origin}/v1/account-setup`, {
    method: 'POST',
    // Its own client address (the QA API trusts one proxy hop), so a long run's many setups never share one IP's budget.
    headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': `10.${rand255()}.${rand255()}.${rand255() + 1}` },
    body: JSON.stringify({ token, password, acceptedTermsVersion: CURRENT_TERMS.version }),
  });
  expect(set.ok, `set password ${set.status}`).toBe(true);
}

/** MUT-433/434: the operator turns a per-user feature on (agent_access lets the person connect an agent). */
export async function grantFeature(userId: string, feature = 'agent_access'): Promise<void> {
  const res = await fetch(`${liveState().origin}/admin/v1/users/${userId}/features/${feature}`, { method: 'PUT', headers: admin() });
  expect(res.status, `grant ${feature} ${await res.clone().text()}`).toBe(200);
}

/**
 * MUT-1065: the operator has made the current partner terms final (the admin twin of Operator › Partners' switch), so a
 * partner can accept them. Idempotent: the same state again writes nothing. The live API is shared by the run, so a
 * spec that needs the draft state reads /v1/partner-terms rather than assuming it.
 */
export async function makePartnerTermsFinal(): Promise<void> {
  await setPartnerTermsState('FINAL');
}

/** MUT-1065: the partner terms' status through the admin token; 409 CONFLICT TERMS_ACCEPTED on DRAFT once anyone accepted. */
export async function setPartnerTermsState(state: 'FINAL' | 'DRAFT'): Promise<void> {
  const res = await fetch(`${liveState().origin}/admin/v1/partner-terms/status`, { method: 'PUT', headers: admin(), body: JSON.stringify({ state }) });
  expect(res.status, `partner terms ${state} ${await res.clone().text()}`).toBe(200);
}

/** MUT-1065: the partner terms' status as the operator sees it. */
export async function partnerTermsAdmin(): Promise<{ version: string; state: 'DRAFT' | 'FINAL'; finalAt: string | null; acceptances: number }> {
  const res = await fetch(`${liveState().origin}/admin/v1/partner-terms`, { headers: admin() });
  expect(res.status).toBe(200);
  return (await res.json()) as { version: string; state: 'DRAFT' | 'FINAL'; finalAt: string | null; acceptances: number };
}

/** MUT-358: the operator comps a person's own profiles (a pilot grant), so their writes pass the lapse gate (ADR-181). */
export async function grantCoverage(userId: string): Promise<void> {
  const res = await fetch(`${liveState().origin}/admin/v1/billing/grants`, {
    method: 'POST',
    headers: { ...admin(), 'content-type': 'application/json' },
    body: JSON.stringify({ userId, tier: 'FREELANCER', reason: 'release-QA pilot comp' }),
  });
  expect(res.status, `grant coverage ${await res.clone().text()}`).toBe(201);
}

/** The operator approves or declines the waiting signup for `email` (/admin/v1/signup-reviews). */
export async function decideReview(email: string, decision: 'approve' | 'decline'): Promise<void> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/admin/v1/signup-reviews?state=pending&limit=100`, { headers: admin() });
  const reviews = ((await res.json()) as { data: Array<{ userId: string | null; email: string | null }> }).data;
  const review = reviews.find((r) => r.email === email);
  expect(review?.userId, `a pending review for ${email}`).toBeTruthy();
  const decided = await fetch(`${origin}/admin/v1/signup-reviews/${review!.userId}/${decision}`, { method: 'POST', headers: admin(), body: '{}' });
  expect(decided.status, `${decision} ${await decided.clone().text()}`).toBe(200);
}

/** MUT-460: a random client address per request, so the API's per-IP budgets (one trusted proxy hop) never add up. */
const randomIp = () => `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 254) + 1).join('.')}`;
export const SIGNUP_PASSWORD = 'a waiting signup passphrase';

/**
 * MUT-460: a signup waiting for the operator, made as /signup and /setup make one (Turnstile's always-pass test secret
 * on this dev API): an @gmail.com address is webmail, so it waits for review. Returns the address.
 */
export async function pendingSignup(label: string): Promise<string> {
  const { origin } = liveState();
  const email = address(label, 'gmail.com');
  const asked = await fetch(`${origin}/v1/signups`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() },
    body: JSON.stringify({ email, locale: 'en', turnstileToken: 'qa-turnstile-test-token' }),
  });
  expect(asked.status, `signup ${await asked.clone().text()}`).toBe(202);
  const token = new URL(setupLinkIn(await mailTo(email, 'finish-signup'))).hash.slice(1);
  const set = await fetch(`${origin}/v1/account-setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() },
    body: JSON.stringify({ token, password: SIGNUP_PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }),
  });
  expect(set.ok, `finish signup ${set.status}`).toBe(true);
  // MUT-737: with open sign-up (the QA API runs OPEN_SIGNUP) the account opens at once; there is no review queue.
  expect(((await set.json()) as { status: string }).status).toBe('ACTIVE');
  return email;
}

/** MUT-460: makes a person an operator (MUT-459). The admin route refuses one with no passkey, so add one first. */
export async function grantOperator(userId: string): Promise<void> {
  const res = await fetch(`${liveState().origin}/admin/v1/users/${userId}/operator`, { method: 'PUT', headers: admin() });
  expect(res.status, `grant operator ${await res.clone().text()}`).toBe(200);
}

/** MUT-460: whether `email` can sign in with `password` now (an approved signup can; one under review or gone can't). */
export async function signsIn(email: string, password: string): Promise<boolean> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/v1/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() },
    body: JSON.stringify({ email, password }),
  });
  return res.ok;
}

/** MUT-461: a portal session for `email`, as another of their devices holds one: its cookie, for `sessionWorks`. */
export async function liveSession(email: string, password: string): Promise<string> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/v1/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status, `sign in ${email}`).toBe(201);
  const cookie = /mut_session=[^;]+/.exec(res.headers.get('set-cookie') ?? '')?.[0];
  expect(cookie, 'a session cookie').toBeTruthy();
  return cookie!;
}

/** MUT-2268: the site-attributed sign-ups since `since` (YYYY-MM-DD), as the weekly Pulse reads them (counts only). */
export async function siteLeads(since: string): Promise<{ signups: number; pages: Array<{ value: string; signups: number }>; by: { ai_source: Array<{ value: string; signups: number }> }; line: string }> {
  const res = await fetch(`${liveState().origin}/admin/v1/acquisition/summary?since=${since}`, { headers: admin() });
  expect(res.status).toBe(200);
  return (await res.json()) as { signups: number; pages: Array<{ value: string; signups: number }>; by: { ai_source: Array<{ value: string; signups: number }> }; line: string };
}

/** MUT-462: a person's grants, and whether a feature is on for them, as the admin token reads them (the CLI's view). */
export async function adminGrants(userId: string): Promise<Array<{ id: string; reason: string; grantedBy: string; revokedAt: string | null; tier: string }>> {
  const res = await fetch(`${liveState().origin}/admin/v1/billing/grants?userId=${userId}`, { headers: admin() });
  expect(res.status).toBe(200);
  return ((await res.json()) as { grants: Array<{ id: string; reason: string; grantedBy: string; revokedAt: string | null; tier: string }> }).grants;
}

export async function featureHolders(feature = 'agent_access'): Promise<string[]> {
  const res = await fetch(`${liveState().origin}/admin/v1/features/${feature}`, { headers: admin() });
  expect(res.status).toBe(200);
  return ((await res.json()) as { holders: Array<{ userId: string }> }).holders.map((h) => h.userId);
}

/** MUT-461: whether a session from `liveSession` still works (a sign out everywhere or a disable ends it). */
export async function sessionWorks(cookie: string): Promise<boolean> {
  return (await fetch(`${liveState().origin}/v1/me`, { headers: { cookie } })).ok;
}

/** Age every open SIGNUP link for `email` past its 24 h, in the QA database (D12): no waiting, no clock route. */
export function expireSignupLinks(email: string): void {
  const { container, database } = liveState();
  const sql = `UPDATE account_setup_tokens SET "expiresAt" = now() - interval '1 minute' WHERE email = '${email.replace(/'/g, "''")}' AND purpose = 'SIGNUP'`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/**
 * MUT-370: "30 days later" for the passkey suggestion. Moves the hide that Not now set into the past for `email`, in
 * the QA database (no clock route), so the next offer is due.
 */
export function lapsePasskeyPromptHide(email: string): void {
  const { container, database } = liveState();
  const past = `to_jsonb(to_char((now() - interval '1 minute') AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))`;
  const sql = `UPDATE users SET "passkeyPrompt" = jsonb_set("passkeyPrompt", '{hiddenUntil}', ${past}) WHERE email = '${email.replace(/'/g, "''")}' AND "passkeyPrompt" IS NOT NULL`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** The moments ledger 30 days on: the person's shown and answered moments are a month old, so today's attention budget is free again. */
export function ageMomentLedger(email: string): void {
  const { container, database } = liveState();
  const sql = `UPDATE moment_events SET "at" = "at" - interval '30 days' WHERE "userId" = (SELECT id FROM users WHERE email = '${email.replace(/'/g, "''")}')`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/**
 * Home asks one thing per tab and spends a day's budget on it (MUT-1224). For flows about another card: the AI-reading ask,
 * which comes first, is answered Not now as its button does, and `newVisit` is the same person in a new tab a month later.
 */
export async function putOffReceiptAiAsk(page: Page): Promise<void> {
  const { origin } = liveState();
  const me = (await (await page.request.get('/v1/me')).json()) as { receiptAi?: { ask?: string | null } };
  if (me.receiptAi?.ask) expect((await page.request.post('/v1/me/prompts/receiptAi/answer', { data: { answer: 'later', approach: me.receiptAi.ask }, headers: { origin } })).ok()).toBe(true);
}

export async function newVisit(page: Page, email: string): Promise<void> {
  ageMomentLedger(email);
  await page.evaluate(() => sessionStorage.removeItem('mut-moment-tab'));
  await page.reload();
}

/** MUT-788: asks for the signup link the way /signup does (Turnstile's always-pass test secret on this dev API); the mail lands in the outbox. */
export async function requestSignupLink(email: string, locale: 'en' | 'ar' = 'en', partnerCode?: string): Promise<void> {
  const { origin } = liveState();
  const asked = await fetch(`${origin}/v1/signups`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() },
    // MUT-580: the /join code rides the request, as the /join page sends it.
    body: JSON.stringify({ email, locale, turnstileToken: 'qa-turnstile-test-token', ...(partnerCode ? { partnerCode } : {}) }),
  });
  expect(asked.status, `signup ${await asked.clone().text()}`).toBe(202);
}

/** Sign a page's browser in through the portal's own form. */
export async function signInThroughForm(page: Page, email: string, password: string, language: 'en' | 'ar' = 'en'): Promise<void> {
  const label = language === 'ar' ? { email: 'البريد الإلكتروني', password: 'كلمة المرور', submit: 'تسجيل الدخول' } : { email: 'Email', password: 'Password', submit: 'Sign in' };
  await page.goto('/sign-in');
  // MUT-2318 (EMAIL_FIRST_SIGN_IN): the first screen asks for the email only; the password is one of the ways in, chosen after it.
  await page.getByLabel(label.email, { exact: true }).fill(email);
  await page.getByRole('button', { name: label.password, exact: true }).click();
  await page.getByLabel(label.password, { exact: true }).fill(password);
  await page.getByRole('button', { name: label.submit, exact: true }).click();
}

/**
 * MUT-2319 (EMAIL_FIRST_SIGN_IN): the /signup screen asks for the email and the Terms box; Next stays dimmed until the box is ticked.
 * Ticks it and presses Next. The marketing box stays unticked unless `marketing` (a yes: Product news then reaches the account, and no second ask follows).
 */
export async function submitSignup(page: Page, language: 'en' | 'ar' = 'en', options: { marketing?: boolean } = {}): Promise<void> {
  if (options.marketing) await page.getByRole('checkbox', { name: language === 'ar' ? /رسائل تسويقية/ : /marketing emails/ }).check();
  await page.getByRole('checkbox', { name: language === 'ar' ? /شروط الخدمة/ : /Terms of service/ }).check();
  await page.getByRole('button', { name: language === 'ar' ? 'التالي' : 'Next', exact: true }).click();
}

/** MUT-2378: the one more ask about marketing emails, after the passkey offer on a self-service sign-up that left the box unticked. Answers No thanks. */
export async function declineMarketingAsk(page: Page, language: 'en' | 'ar' = 'en'): Promise<void> {
  const copy = language === 'ar' ? { title: 'لا تفوّت جديد متابعة وعروضه', no: 'لا، شكرًا' } : { title: 'Don’t miss our news and offers', no: 'No thanks' };
  await expect(page.getByRole('heading', { level: 1, name: copy.title })).toBeVisible();
  await page.getByRole('button', { name: copy.no }).click();
}

/** Choose the page language before the app reads it (the portal's own key; Arabic is the default, ADR-077). */
export async function chooseLanguage(page: Page, language: 'en' | 'ar'): Promise<void> {
  await page.addInitScript((lang) => localStorage.setItem('mutaba3a-portal-language', lang), language);
}

/** MUT-619's setup step, in each language: shown after /setup sets a password on a device that can make a passkey. */
export const SETUP_PASSKEY = {
  en: { title: 'Create a passkey', create: 'Create a passkey', notNow: 'Not now' },
  ar: { title: 'إنشاء مفتاح مرور', create: 'إنشاء مفتاح مرور', notNow: 'ليس الآن' },
} as const;

/**
 * MUT-619: this app's portal can make passkeys (WEBAUTHN_RP_ID=localhost), so setting a password on /setup now ends on
 * the passkey step. Flows about something else answer it with Not now, as most people who skip it would.
 */
export async function skipSetupPasskey(page: Page, language: 'en' | 'ar' = 'en'): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: SETUP_PASSKEY[language].title })).toBeVisible();
  await page.getByRole('button', { name: SETUP_PASSKEY[language].notNow }).click();
}

/** MUT-1647: the AI reading agreement, the last step of both signup paths while the start ask is due (RECEIPT_AI on). */
export const SETUP_AI_STEP = {
  en: { title: 'Read receipts with AI?', agree: 'Agree and turn on', notNow: 'Not now' },
  ar: { title: 'قراءة الإيصالات بالذكاء الاصطناعي؟', agree: 'موافقة وتشغيل', notNow: 'ليس الآن' },
} as const;

/** MUT-2139: the "Your categories" step after Your business, shown while CATEGORY_SETUP is on. Flows about something else Skip it. */
export const SETUP_CATEGORIES_STEP = {
  en: { title: 'Your categories', skip: 'Skip' },
  ar: { title: 'تصنيفاتك', skip: 'تخطّي' },
} as const;

/**
 * MUT-1647 + MUT-2139: a new account may end signup on the "Your categories" step (CATEGORY_SETUP on) and then on the AI
 * reading agreement (RECEIPT_AI on, the env runs the OCR sidecar). Flows about something else answer the categories with
 * Skip and the agreement with Not now when they come; without them they go on unchanged. Waits until the page either leaves
 * /setup or shows a step, and loops because the agreement follows the categories.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- kept so callers that know the language still compile; the step matches either
export async function passSetupAiStep(page: Page, _language: 'en' | 'ar' = 'en'): Promise<void> {
  // The page may be in the other language than the caller expects (reachHome knows none), so each step matches both.
  const either = (en: string, ar: string) => new RegExp(`^(${[en, ar].map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})$`);
  const aiHeading = page.getByRole('heading', { level: 2, name: either(SETUP_AI_STEP.en.title, SETUP_AI_STEP.ar.title) });
  const categoriesHeading = page.getByRole('heading', { level: 1, name: either(SETUP_CATEGORIES_STEP.en.title, SETUP_CATEGORIES_STEP.ar.title) });
  const notNow = either(SETUP_AI_STEP.en.notNow, SETUP_AI_STEP.ar.notNow);
  const skip = either(SETUP_CATEGORIES_STEP.en.skip, SETUP_CATEGORIES_STEP.ar.skip);
  for (let step = 0; step < 3; step += 1) {
    const left = page.waitForURL((url) => !url.pathname.startsWith('/setup'), { timeout: 15_000 }).then(() => 'left' as const);
    const aiShown = aiHeading.waitFor({ timeout: 15_000 }).then(() => 'ai' as const);
    const categoriesShown = categoriesHeading.waitFor({ timeout: 15_000 }).then(() => 'categories' as const);
    for (const pending of [left, aiShown, categoriesShown]) pending.catch(() => undefined); // the losers time out unobserved
    const outcome = await Promise.race([left, aiShown, categoriesShown]).catch(() => 'left' as const);
    if (outcome === 'left') return;
    await page.getByRole('button', { name: outcome === 'ai' ? notNow : skip }).click();
    // The step pressed stays drawn while its answer is saved; the next look must not find it again.
    await (outcome === 'ai' ? aiHeading : categoriesHeading).waitFor({ state: 'hidden' });
  }
}

/** MUT-788: the first screen of a signup link's /setup, "What will you track?", and its two tiles. */
export const SIGNUP_CHOICE = {
  en: { title: 'What will you track?', business: 'For a business', private: 'For my own expenses' },
  ar: { title: 'ماذا ستتابع؟', business: 'لمصلحة', private: 'لمصاريفي الشخصية' },
} as const;

/**
 * MUT-788: a signup link opens on the choice before the password; flows about something else press a tile and go on.
 * `private` is the shorter road to the app for a flow that never needs a business profile (its tour ends on capture).
 */
export async function chooseSignupPath(page: Page, language: 'en' | 'ar', path: 'business' | 'private'): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: SIGNUP_CHOICE[language].title })).toBeVisible();
  await page.getByRole('button', { name: SIGNUP_CHOICE[language][path] }).click();
}

const SCAN_TOUR = {
  en: { scan1: 'Photograph a receipt', next: 'Next', cta: 'Scan a receipt' },
  ar: { scan1: 'صوّر إيصالًا', next: 'التالي', cta: 'مسح إيصال' },
} as const;

/** MUT-788: the private path's three receipt screens, pressed through (Next, Next, then the button that opens capture). */
export async function passReceiptTour(page: Page, language: 'en' | 'ar'): Promise<void> {
  const copy = SCAN_TOUR[language];
  await expect(page.getByRole('heading', { level: 1, name: copy.scan1 })).toBeVisible();
  await page.getByRole('button', { name: copy.next }).click();
  await page.getByRole('button', { name: copy.next }).click();
  await page.getByRole('button', { name: copy.cta }).click();
  await passSetupAiStep(page, language);
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}\/expenses/);
}

/**
 * MUT-710: turns two-step sign-in on for `email`, through the API as the You › Account drawer does (sign in, start an
 * enrolment with the current password, confirm with a code). The authenticator method returns its secret, so a spec can
 * compute the app's codes; the email method reads its test code from the outbox. Returns the 10 recovery codes.
 *
 * The confirm uses the current 30 s step, which the server then refuses to accept again (replay): a spec that signs in
 * with the app afterwards types `appCode(secret, 1)`, the next step, which the server's ±1 step window accepts.
 */
export async function enableTwoFactor(email: string, password: string, method: 'totp' | 'email'): Promise<{ secret: string | null; recoveryCodes: string[] }> {
  const { origin } = liveState();
  const cookie = await liveSession(email, password);
  const headers = { 'content-type': 'application/json', origin, cookie, 'x-forwarded-for': randomIp() };
  const started = await fetch(`${origin}/v1/me/two-factor/enrolment`, { method: 'POST', headers, body: JSON.stringify({ method, currentPassword: password }) });
  expect(started.status, `start two-step ${await started.clone().text()}`).toBe(201);
  const enrolment = (await started.json()) as { enrolmentToken: string; secret: string | null };
  const code = method === 'totp' ? appCode(enrolment.secret!, 0) : codeFromMail(await mailTo(email, 'two-factor-code'));
  const confirmed = await fetch(`${origin}/v1/me/two-factor/enrolment/confirm`, { method: 'POST', headers, body: JSON.stringify({ enrolmentToken: enrolment.enrolmentToken, code }) });
  expect(confirmed.status, `confirm two-step ${await confirmed.clone().text()}`).toBe(201);
  return { secret: enrolment.secret, recoveryCodes: ((await confirmed.json()) as { recoveryCodes: string[] }).recoveryCodes };
}

/** The authenticator app's code now (`ahead` = 0) or `ahead` 30-second steps later, from the secret the enrolment shows. */
export function appCode(secret: string, ahead: number): string {
  return totpAt(secret.replace(/\s/g, ''), stepOf(new Date()) + ahead);
}

/** The 6-digit code on its own line in a two-step mail. */
export function codeFromMail(mail: Mail): string {
  const code = mail.text.match(/^\d{6}$/m)?.[0];
  expect(code, `a 6-digit code on its own line in the ${mail.template} mail`).toBeTruthy();
  return code!;
}

/** MUT-950: the operator changes plan limits through the admin route (an increase now, a decrease from next month). */
export async function setPlanLimits(limits: Record<string, Record<string, number>>): Promise<{ limits: Record<string, Record<string, number>>; scheduled: { plan: string; field: string; value: number; effectiveFrom: string }[]; cancelled: number }> {
  const res = await fetch(`${liveState().origin}/admin/v1/plan-limits`, { method: 'PUT', headers: admin(), body: JSON.stringify({ limits }) });
  expect(res.status, `plan limits ${await res.clone().text()}`).toBe(200);
  return (await res.json()) as Awaited<ReturnType<typeof setPlanLimits>>;
}

/** MUT-950: the limits in force, as the operator sees them. */
export async function planLimitsInForce(): Promise<Record<string, Record<string, number>>> {
  const res = await fetch(`${liveState().origin}/admin/v1/plan-limits`, { headers: admin() });
  expect(res.status).toBe(200);
  return ((await res.json()) as { limits: Record<string, Record<string, number>> }).limits;
}

/** MUT-702/735: the operator grants a person a plan (an operator grant names the tier), as /admin does. */
export async function grantPlan(userId: string, tier: 'SOLO' | 'BUSINESS' | 'FIRM'): Promise<void> {
  const res = await fetch(`${liveState().origin}/admin/v1/billing/grants`, {
    method: 'POST',
    headers: { ...admin(), 'content-type': 'application/json' },
    body: JSON.stringify({ userId, tier, reason: 'release-QA usage plan' }),
  });
  expect(res.status, `grant ${tier} ${await res.clone().text()}`).toBe(201);
}

/**
 * MUT-759 (pilot, ADR-296): a pilot grant through the admin route, as `billing:grant --cohort` makes it: Business, the
 * cohort, optionally the referring accountant, an expiry (60 days without one) and the tester's yes (MUT-777).
 */
export async function grantPilot(userId: string, options: { cohort?: string; accountantId?: string; expiresAt?: string; watchConsent?: boolean } = {}): Promise<{ id: string; expiresAt: string }> {
  const res = await fetch(`${liveState().origin}/admin/v1/billing/grants`, {
    method: 'POST',
    headers: admin(),
    body: JSON.stringify({
      userId,
      tier: 'BUSINESS',
      reason: 'release-QA pilot',
      cohort: options.cohort ?? 'qa-pilot',
      ...(options.accountantId ? { referredByUserId: options.accountantId } : {}),
      ...(options.expiresAt ? { expiresAt: options.expiresAt } : {}),
      ...(options.watchConsent ? { watchConsent: true } : {}),
    }),
  });
  expect(res.status, `grant pilot ${await res.clone().text()}`).toBe(201);
  return (await res.json()) as { id: string; expiresAt: string };
}

/** MUT-759: revoke a grant through the admin route (a pilot's end, or the first half of an extension). */
export async function revokeGrant(grantId: string): Promise<void> {
  const res = await fetch(`${liveState().origin}/admin/v1/billing/grants/${grantId}`, { method: 'DELETE', headers: admin() });
  expect(res.status, `revoke ${await res.clone().text()}`).toBe(200);
}

/**
 * MUT-735 (ADR-281): this Jerusalem month's usage for a person, written into the QA database as the meters would have
 * written it (one event per document or scan, then the counters). Real issuing needs a Tax Authority setup and scans a
 * bucket; the live metering of a finished scan is proven by `usage.billing-usage`.
 */
export function seedUsage(userId: string, plan: 'solo' | 'business' | 'firm', counts: { documents: number; scans: number }): void {
  const { container, database } = liveState();
  const month = `to_char(now() AT TIME ZONE 'Asia/Jerusalem', 'YYYY-MM')`;
  const events = (kind: string, detail: string, n: number) =>
    n === 0
      ? ''
      : `INSERT INTO usage_events (id, "occurredAt", month, "subjectKey", "actorUserId", "organizationId", kind, detail, plan, door, "entityKey")
         SELECT gen_random_uuid(), now() AT TIME ZONE 'UTC', ${month}, 'user:${userId}', '${userId}', NULL, '${kind}', '${detail}', '${plan}', 'PORTAL', 'qa-' || gen_random_uuid()
         FROM generate_series(1, ${n});`;
  const counter = (meter: string, n: number) =>
    n === 0
      ? ''
      : `INSERT INTO usage_counters ("subjectKey", month, meter, count, plan, "updatedAt") VALUES ('user:${userId}', ${month}, '${meter}', ${n}, '${plan}', now() AT TIME ZONE 'UTC')
         ON CONFLICT ("subjectKey", month, meter) DO UPDATE SET count = usage_counters.count + EXCLUDED.count, plan = EXCLUDED.plan;`;
  const sql = [events('DOCUMENT_ISSUED', 'TAX_INVOICE', counts.documents), counter('DOCUMENTS', counts.documents), events('SCAN', 'LIBRARY', counts.scans), counter('SCANS', counts.scans)].join('\n');
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

export interface SeededPlanChange {
  fromTier: 'STARTER' | 'SOLO' | 'BUSINESS' | 'FIRM';
  toTier: 'STARTER' | 'SOLO' | 'BUSINESS' | 'FIRM';
  kind: 'UPGRADE' | 'DOWNGRADE' | 'TO_STARTER';
  state: 'APPLIED' | 'PENDING' | 'SCHEDULED' | 'UNDONE' | 'FAILED';
  createdAt: Date;
  effectiveAt: Date;
  amountMinor?: number;
  currency?: 'ILS' | 'USD';
}

/**
 * MUT-734 (ADR-291): a person's plan changes, written into the QA database as the change routes write them
 * (`billing_plan_changes`). A row is only ever written after Stripe confirmed the change, and this env has no Stripe;
 * the change itself is portal-live's (the sandbox), the operator's read of the rows is what this is for.
 */
export function seedPlanChanges(userId: string, changes: SeededPlanChange[]): void {
  const { container, database } = liveState();
  const at = (d: Date) => `'${d.toISOString()}'::timestamptz AT TIME ZONE 'UTC'`;
  const sql = changes
    .map(
      (c) => `INSERT INTO billing_plan_changes (id, "userId", "stripeSubscriptionId", "fromTier", "toTier", kind, state, "effectiveAt", "amountMinor", currency, "createdAt", "updatedAt")
         VALUES (gen_random_uuid(), '${userId}', 'sub_qa_${userId.slice(0, 8)}', '${c.fromTier}', '${c.toTier}', '${c.kind}', '${c.state}', ${at(c.effectiveAt)}, ${c.amountMinor ?? 'NULL'}, ${c.currency ? `'${c.currency}'` : 'NULL'}, ${at(c.createdAt)}, ${at(c.createdAt)});`,
    )
    .join('\n');
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/**
 * MUT-1020: payment truth for a referred person, in the QA database (no Stripe on this API): one paid invoice and the
 * referral moved to PAYING, as the webhook's invoice.paid does.
 */
export function seedReferralPayment(userId: string, amountNet = 3900): void {
  const { container, database } = liveState();
  const sql = `INSERT INTO billing_invoices (id, "providerInvoiceId", "userId", "amountNet", tax, currency, "paidAt", "updatedAt")
    VALUES (gen_random_uuid(), 'in_qa_${userId}', '${userId}', ${amountNet}, 0, 'ILS', now() AT TIME ZONE 'UTC', now() AT TIME ZONE 'UTC');
    UPDATE referrals SET status = 'PAYING', "paidAt" = now() AT TIME ZONE 'UTC' WHERE "referredUserId" = '${userId}';`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** MUT-1020: a referral the operator voided (the step-up needs a passkey ceremony; the report only reads the row). */
export function voidReferral(userId: string): void {
  const { container, database } = liveState();
  const sql = `UPDATE referrals SET status = 'VOID', "voidReason" = 'OPERATOR' WHERE "referredUserId" = '${userId}'`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** MUT-1020: a new person signs up through `code` and finishes the setup link, by the API; returns their user id. */
export async function signUpReferred(code: string, label = 'referred'): Promise<string> {
  const { origin, adminToken } = liveState();
  const email = address(label);
  await requestSignupLink(email, 'en', code);
  const token = new URL(setupLinkIn(await mailTo(email, 'finish-signup'))).hash.slice(1);
  await fetch(`${origin}/v1/account-setup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() },
    body: JSON.stringify({ token, password: 'a referred long passphrase', acceptedTermsVersion: CURRENT_TERMS.version, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }),
  }).then((res) => expect(res.status, 'finish the sign-up').toBe(200));
  const found = await fetch(`${origin}/admin/v1/users?email=${encodeURIComponent(email)}`, { headers: { 'x-admin-token': adminToken } });
  return ((await found.json()) as { users: Array<{ id: string }> }).users[0]!.id;
}

export interface SeededMomentRow {
  userId: string;
  momentId: string;
  class: string;
  kind: 'shown' | 'answered' | 'goal' | 'suppressed' | 'sent';
  answer?: string;
  /** `{"group":"shown"|"holdout"}` on a goal row, `{"reason":"holdout"}` on a suppressed one. */
  meta?: Record<string, string>;
}

/**
 * MUT-1232: moments ledger rows written into the QA database as the arbiter, the events route and the nightly goals job
 * write them (`moment_events`, now), so Operator › Moments has numbers to show. The rows' arithmetic is the server's
 * (a unit test); the page's reading of them is what the QA flow records. People must exist (a foreign key).
 */
export function seedMomentRows(rows: SeededMomentRow[]): void {
  const { container, database } = liveState();
  const sql = rows
    .map(
      (r, i) => `INSERT INTO moment_events (id, "userId", "momentId", class, kind, channel, answer, interrupting, at, "clientEventId", meta)
         VALUES (gen_random_uuid(), '${r.userId}', '${r.momentId}', '${r.class}', '${r.kind}', 'portal', ${r.answer ? `'${r.answer}'` : 'NULL'}, true, now() AT TIME ZONE 'UTC', 'qa-${Date.now().toString(36)}-${i}-${r.kind}', ${r.meta ? `'${JSON.stringify(r.meta)}'::jsonb` : 'NULL'});`,
    )
    .join('\n');
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/**
 * MUT-1230: stores a learned moments profile on the person (what the nightly job writes); the console's reading of a stored
 * profile is what the flow records.
 */
export function seedMomentProfile(userId: string, profile: { rhythm: 'daily' | 'batcher' | 'unclear'; multiplier: number; pushHour: number | null }): void {
  const { container, database } = liveState();
  const computedAt = new Date().toISOString();
  const json = JSON.stringify({ ...profile, computedAt });
  const sql = `UPDATE users SET "momentProfile" = '${json}'::jsonb, "momentProfileAt" = '${computedAt}' WHERE id = '${userId}';`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** MUT-1232: what GET /v1/me/moments/next answers a signed-in person (the switches the operator set reach it). */
export async function momentsNext(cookie: string, surface: 'portal' | 'phone' = 'portal'): Promise<{ moment: { id: string } | null; off: string[] }> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/v1/me/moments/next?surface=${surface}`, { headers: { cookie, origin, 'x-forwarded-for': randomIp() } });
  expect(res.status, 'moments next').toBe(200);
  return (await res.json()) as { moment: { id: string } | null; off: string[] };
}

/** MUT-1233: the QA API's job token (qa/support/selfservice-live.mjs), for the product-news job route. */
export const QA_JOB_TOKEN = 'qa-selfservice-job-token-0123456789abcdef';

/** MUT-1233: a month no other run has used, far enough ahead that the issue's month never clashes (the unique column). */
export function newsMonth(): string {
  const year = 3000 + Math.floor(Math.random() * 6000);
  return `${year}-${String(1 + Math.floor(Math.random() * 12)).padStart(2, '0')}`;
}

const LEVANTINE_MONTHS_AR = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];

/** MUT-1300: the Arabic (Levantine) name of a `newsMonth()` month, as the issue's preview and mail write it. */
export function newsMonthNameAr(month: string): string {
  return LEVANTINE_MONTHS_AR[Number(month.slice(5, 7)) - 1];
}

/** MUT-1233: an approved product-news issue, stored as Approve leaves it (the console's own flow is the operator spec). */
export function seedApprovedNews(month: string, subject: { ar: string; en: string }, body: { ar: string; en: string }): void {
  const { container, database } = liveState();
  const q = (text: string) => `'${text.replace(/'/g, "''")}'`;
  const sql = `INSERT INTO product_news_issues (id, month, status, "subjectAr", "subjectEn", "bodyAr", "bodyEn", features, "approvedBy", "approvedAt", "createdAt", "updatedAt")
    VALUES (gen_random_uuid(), '${month}', 'APPROVED', ${q(subject.ar)}, ${q(subject.en)}, ${q(body.ar)}, ${q(body.en)}, ARRAY[]::text[], 'QA', now() AT TIME ZONE 'UTC', now() AT TIME ZONE 'UTC', now() AT TIME ZONE 'UTC');`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** MUT-1233: POST /jobs/v1/product-news/send for a month, as a script or a later scheduler would. */
export async function runNewsJob(month: string): Promise<{ status: string; reason: string | null; sent: number }> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/jobs/v1/product-news/send`, { method: 'POST', headers: { 'x-job-token': QA_JOB_TOKEN, 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() }, body: JSON.stringify({ month }) });
  expect(res.status, 'product-news job').toBe(200);
  return (await res.json()) as { status: string; reason: string | null; sent: number };
}

/** MUT-2052: sets a campaign's sends back five minutes, past the first minute in which an open is a link scanner's. */
export function ageMailSends(campaign: string): void {
  const { container, database } = liveState();
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', `UPDATE mail_sends SET "sentAt" = "sentAt" - interval '5 minutes' WHERE campaign = '${campaign}';`], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** MUT-2052: a weekly guide on record for the person, whose feature they then used (MUT-2053 sends the real ones). */
export function seedConvertedGuide(userId: string, campaign: string): void {
  const { container, database } = liveState();
  const sql = `INSERT INTO mail_sends (id, "userId", mail, campaign, feature, locale, "sentAt", "convertedAt")
    VALUES (gen_random_uuid(), '${userId}', 'weekly-guide', '${campaign}', 'portal', 'ar', now() AT TIME ZONE 'UTC' - interval '3 days', now() AT TIME ZONE 'UTC');`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

// ---- MUT-2053 (epic MUT-2048, ADR-745): the weekly guide mail ---------------------------------------------------------

function sqlOnLive(sql: string): void {
  const { container, database } = liveState();
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** Sets when the account was made, `days` ago (the guide waits out an account's first 7 days). */
export function setAccountAge(userId: string, days: number): void {
  sqlOnLive(`UPDATE users SET "createdAt" = now() AT TIME ZONE 'UTC' - interval '${days} days' WHERE id = '${userId}';`);
}

export const isoWeekNow = () => isoWeekOf(new Date());

/** A weekly guide the person already got, as the sender records it (in the ledger, which is what the next run reads too). */
export function seedGuideSent(userId: string, week: string, feature: string): void {
  sqlOnLive(`INSERT INTO moment_events (id, "userId", "momentId", class, kind, channel, interrupting, at, "clientEventId", meta)
    VALUES (gen_random_uuid(), '${userId}', 'news.weekly_guide', 'commercial', 'sent', 'email', false, now() AT TIME ZONE 'UTC' - interval '1 hour', 'guide:${week}:${userId}', '${JSON.stringify({ week, guideId: 'scan-a-receipt', feature })}'::jsonb);`);
}

export interface WeeklyGuideRun {
  summary: { week: string; skipped: string | null; due: number; sent: number };
  rows: Array<{ userId: string; locale: string; action: string; skip: string | null; guideId: string | null; outcome: string | null }>;
}

/** POST /admin/v1/weekly-guide/send: the operator's run. `text` is the answer as sent, to look for what must not be in it. */
export async function runWeeklyGuide(dryRun: boolean): Promise<{ text: string; run: WeeklyGuideRun }> {
  const res = await fetch(`${liveState().origin}/admin/v1/weekly-guide/send`, { method: 'POST', headers: admin(), body: JSON.stringify({ dryRun }) });
  const text = await res.text();
  expect(res.status, `weekly guide ${text}`).toBe(200);
  return { text, run: JSON.parse(text) as WeeklyGuideRun };
}

/** POST /jobs/v1/weekly-guide/send, as Cloud Scheduler calls it on Sundays. */
export async function runWeeklyGuideJob(): Promise<WeeklyGuideRun['summary']> {
  const res = await fetch(`${liveState().origin}/jobs/v1/weekly-guide/send`, { method: 'POST', headers: { 'x-job-token': QA_JOB_TOKEN } });
  expect(res.status, 'weekly guide job').toBe(200);
  return (await res.json()) as WeeklyGuideRun['summary'];
}

/** A mail category turned on or off by the signed-in person. */
export async function putMailPref(cookie: string, category: string, on: boolean): Promise<void> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/v1/me/mail-prefs`, { method: 'PUT', headers: { cookie, origin, 'content-type': 'application/json', 'x-forwarded-for': randomIp() }, body: JSON.stringify({ category, on }) });
  expect(res.status, `mail pref ${category}`).toBe(200);
}

/** What a mail-off page's button sends, with the token of the person's own mail. */
export async function mailOffPage(userId: string, door: 'marketing-off' | 'category', body: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const { origin, pepper } = liveState();
  const res = await fetch(`${origin}/v1/mail-preferences/${door}`, { method: 'POST', headers: { origin, 'content-type': 'application/json', 'x-forwarded-for': randomIp() }, body: JSON.stringify({ token: mailOffToken(pepper, userId), ...body }) });
  expect(res.status, `mail-off ${door}`).toBe(200);
  return (await res.json()) as Record<string, unknown>;
}

// ---- MUT-1374 (epic MUT-1238, ADR-476): the support desk's mail and reply-clock sweep ---------------------------------

/** An account the support desk's alerts reach: the operator mark set in the QA database (a real mark needs a passkey, which these flows don't test). */
export function markOperator(userId: string): void {
  const { container, database } = liveState();
  const sql = `UPDATE users SET "operatorAt" = now() WHERE id = '${userId.replace(/[^0-9a-f-]/g, '')}'`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** A person asks for help from inside the app (SUPPORT_DESK_ENABLED is on in the QA API): the thread's id and its reply-by. */
export async function askSupport(cookie: string, category: string, body: string): Promise<{ id: string; replyBy: string }> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/v1/support/threads`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp(), cookie, 'idempotency-key': `qa-support-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
    body: JSON.stringify({ category, body }),
  });
  expect(res.status, `ask for help ${await res.clone().text()}`).toBe(201);
  return (await res.json()) as { id: string; replyBy: string };
}

/** Moves a thread's reply-by to `minutes` from now in the QA database (no clock route): the sweep then finds it close to its time. */
export function seedSupportReplyBy(threadId: string, minutes: number): void {
  const { container, database } = liveState();
  const sql = `UPDATE support_threads SET "replyBy" = now() + interval '${Number(minutes)} minutes', "nudgedAt" = NULL, "lateNudgedAt" = NULL WHERE id = '${threadId.replace(/[^0-9a-f-]/g, '')}'`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
}

/** Runs the support desk's sweep now, as Cloud Scheduler does every ten minutes (the job token). */
export async function runSupportSweep(): Promise<{ nudgedDueSoon: number; nudgedLate: number; purged: number }> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/jobs/v1/support/sweep`, { method: 'POST', headers: { 'x-job-token': QA_JOB_TOKEN, 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() } });
  expect(res.status, `support sweep ${await res.clone().text()}`).toBe(200);
  return (await res.json()) as { nudgedDueSoon: number; nudgedLate: number; purged: number };
}

/** Runs Monday's support numbers job now, as Cloud Scheduler does at 08:00 Jerusalem time (the job token). */
export async function runSupportWeekly(): Promise<{ from: string; to: string; operators: number; sent: number }> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/jobs/v1/support/weekly`, { method: 'POST', headers: { 'x-job-token': QA_JOB_TOKEN, 'content-type': 'application/json', origin, 'x-forwarded-for': randomIp() } });
  expect(res.status, `support weekly ${await res.clone().text()}`).toBe(200);
  return (await res.json()) as { from: string; to: string; operators: number; sent: number };
}

// ---- MUT-1242 (epic MUT-1238, ADR-477): reply by email ------------------------------------------------------------------

/**
 * Gives a thread the reply address a staff reply mail would have carried: the token's SHA-256 in the QA database (an operator's
 * reply needs a passkey, which these flows don't test). Returns the address the person would answer.
 */
export function seedSupportReplyAddress(threadId: string): string {
  const { container, database } = liveState();
  const token = randomBytes(16).toString('hex');
  const sql = `UPDATE support_threads SET "replyTokenHash" = '${createHash('sha256').update(token).digest('hex')}' WHERE id = '${threadId.replace(/[^0-9a-f-]/g, '')}'`;
  execFileSync('docker', ['exec', container, 'psql', '-U', 'mutaba3a', '-d', database, '-v', 'ON_ERROR_STOP=1', '-c', sql], { stdio: ['ignore', 'ignore', 'inherit'] });
  return `reply+${token}@mtb3a.cloud`;
}

/** Feeds one mail to the desk through the dev-inbound route (the Worker's door, non-production only): the job's outcome. */
export async function sendSupportMail(input: { from: string; to: string; body: string; headers?: Record<string, string> }): Promise<{ status: string; outcome?: string }> {
  const { origin, adminToken } = liveState();
  const mime = [`From: ${input.from}`, `To: ${input.to}`, 'Subject: Re: Reply from MTB3A support', `Message-ID: <qa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@mail.example.test>`, ...Object.entries(input.headers ?? {}).map(([k, v]) => `${k}: ${v}`), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', input.body, ''].join('\r\n');
  const res = await fetch(`${origin}/admin/v1/dev-inbound?to=${encodeURIComponent(input.to)}&from=${encodeURIComponent(input.from)}`, { method: 'POST', headers: { 'x-admin-token': adminToken, 'content-type': 'message/rfc822' }, body: mime });
  expect(res.status, `dev-inbound ${await res.clone().text()}`).toBe(200);
  return (await res.json()) as { status: string; outcome?: string };
}

/** The person's own view of one of their threads. */
export async function supportThreadOf(cookie: string, threadId: string): Promise<{ status: string; messages: { from: string; body: string }[] }> {
  const { origin } = liveState();
  const res = await fetch(`${origin}/v1/support/threads/${threadId}`, { headers: { origin, 'x-forwarded-for': randomIp(), cookie } });
  expect(res.status, `thread ${await res.clone().text()}`).toBe(200);
  return (await res.json()) as { status: string; messages: { from: string; body: string }[] };
}

/** Lands on the new account's Home (past /setup's AI step). MUT-2630: there is no trial step. */
export async function reachHome(page: Page, timeout = 15_000): Promise<void> {
  if (new URL(page.url()).pathname.startsWith('/setup')) await passSetupAiStep(page);
  await expect(page).toHaveURL(/\/p\/[0-9a-f-]{36}$/, { timeout });
}

/**
 * MUT-2420 (ADR-785, CORE_INVOICING): confirmed billing details for a QA business, so a flow about something else meets no
 * "Confirm billing details" prompt on Home and no read-only day after BILLING_DETAILS_DUE. Israel's, which an unconfirmed
 * business already works as, so nothing else changes; the server takes them with the switch off too. The prompt's own
 * flows (outside-israel.spec.ts) make their businesses without them.
 */
export const qaBillingDetails = (legalName: string) => ({ legalName, line1: '1 Test Street', city: 'Ramallah', country: 'IL' });

const BILLING_COPY = {
  en: { country: 'Country', legalName: /^Legal name/, line1: /^Address/, city: /^City/, postal: /^Postal code/ },
  ar: { country: 'البلد', legalName: /^الاسم القانوني/, line1: /^العنوان/, city: /^المدينة/, postal: /^الرمز البريدي/ },
} as const;

/** Whether this server asks a new business for its billing address (`core_invoicing` on /v1/me). */
export async function asksBillingAddress(page: Page): Promise<boolean> {
  const me = (await (await page.request.get('/v1/me')).json()) as { user: { features: string[] } };
  return me.user.features.includes('core_invoicing');
}

/**
 * Signup's "Your business", below the business name: the address and the country. With the switch on it is the billing
 * address (country first, a legal name), filled for Israel so the flow goes on as it does with the switch off.
 */
export async function fillBusinessAddress(page: Page, language: 'en' | 'ar', labels: { line1: string; city: string; country: string; postal?: string }, postal?: string): Promise<void> {
  if (await asksBillingAddress(page)) {
    const c = BILLING_COPY[language];
    await page.getByRole('combobox', { name: c.country }).selectOption('IL');
    await page.getByLabel(c.legalName).fill('QA business');
    await page.getByLabel(c.line1).fill('1 Test Street');
    await page.getByLabel(c.city).fill('Ramallah');
    if (postal) await page.getByLabel(c.postal).fill(postal);
    return;
  }
  await page.getByLabel(labels.line1).fill('1 Test Street');
  await page.getByLabel(labels.city).fill('Ramallah');
  if (postal) await page.getByLabel(labels.postal!).fill(postal);
  await page.getByLabel(labels.country, { exact: true }).selectOption('PS');
}
