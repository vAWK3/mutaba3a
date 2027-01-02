import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';

/**
 * ADR-037 decision 1 / TD-018: accounts were operator-issued only. ADR-159 (MUT-366, ADR-175) opened exactly two
 * public doors, reviewed and named here: POST /v1/signups (behind SELF_SIGNUP_ENABLED) and POST /v1/account-recovery.
 * No other route outside the operator surface (`/admin/`) may let anyone sign up, register, be invited or reset a
 * password, in any environment. This walks both the router and the published contract so neither can grow one unnoticed.
 */
const FORBIDDEN = /sign-?up|register|invite|forgot|reset/i;
/**
 * MUT-366: the reviewed exceptions. (`/v1/account-recovery` doesn't match the pattern, but it is the other door.)
 * MUT-434: `/oauth/register` registers an OAuth *client app* (RFC 7591), never a person: it creates no account, signs
 * nobody in, and an agent can only act for a person who signs in and approves it on the consent page.
 * MUT-559 (ADR-245): an owner's invite of their accountant to read one profile. Checking and accepting it create no
 * account; signing up from it creates one only for the invited address, which the mailed link proves, and signs no one
 * in (the person signs in afterwards, as after /setup). Behind ACCOUNTANT_ACCESS.
 */
/**
 * MUT-787: `/v1/me/signup-choice` records business or private on a signed-in account that already exists; it creates nothing.
 */
/**
 * MUT-1044 (ADR-378): the phone's Create an account is not a new path. It is the emailed-code pair already listed below
 * (POST /v1/device-sign-in-codes with a `partnerCode`, then POST /v1/device-sessions/code), behind DEVICE_SIGNUP (off by
 * default; config refuses it without SELF_SIGNUP_ENABLED and OPEN_SIGNUP). The account exists only once the code mailed
 * to the address comes back, as a SIGNUP link's redeem (ADR-175 §2). The last test here pins the default: off, it creates nothing.
 */
/**
 * MUT-306 (firm-books D3, D10), reviewed and added on purpose: a firm owner invites a person into their firm. The link
 * goes only to the invited address. Its redeem creates an account only for that address, which the mailed link
 * proves, only when no account holds it, never sets or resets an existing account's password, and signs no one in;
 * accept and decline need the invited address's own session. The owner's routes create no account.
 */
const FIRM_INVITATION_PATHS = [
  '/v1/members/invitations',
  '/v1/members/invitations/{invitationId}/resend',
  '/v1/members/invitations/{invitationId}/revoke',
  '/v1/members/invitations/:invitationId/resend',
  '/v1/members/invitations/:invitationId/revoke',
  '/v1/invitations/check',
  '/v1/invitations/redeem',
  '/v1/invitations/{invitationId}/accept',
  '/v1/invitations/{invitationId}/decline',
  '/v1/invitations/:invitationId/accept',
  '/v1/invitations/:invitationId/decline',
];
const REVIEWED_SELF_SERVICE_PATHS: ReadonlySet<string> = new Set([
  '/v1/signups',
  // BAR-38 (ADR-720 d5), deliberately: a Barmajiyat account opens any Barmajiyat product. The account is made only from an address
  // Identity verified (a signed token, never a typed address), only when no MTB3A account holds it, with the IP limiter and terms.
  '/v1/auth/identity/signup',
  '/oauth/register',
  '/v1/accountant-invites/check',
  '/v1/accountant-invites/waiting',
  '/v1/accountant-invites/accept',
  '/v1/accountant-invites/signup',
  '/v1/me/signup-choice',
  // MUT-1098 (ADR-387), deliberately: a profile's main owner invites a partner (session), and the partner checks,
  // accepts, declines or signs up from the mailed link. The signup creates an account only from a valid invite's token
  // (the address the main owner typed, proved by the mailbox), with Turnstile and the terms, like the accountant's.
  '/v1/profiles/:profileId/owner-invites',
  '/v1/profiles/{profileId}/owner-invites',
  '/v1/profiles/:profileId/owner-invites/:inviteId',
  '/v1/profiles/{profileId}/owner-invites/{inviteId}',
  '/v1/owner-invites/check',
  '/v1/owner-invites/accept',
  '/v1/owner-invites/decline',
  '/v1/owner-invites/signup',
  // MUT-2001 (ADR-626), deliberately: an accountant accepts or declines on the desk an owner's invite addressed to their own
  // verified email (the same rules as /v1/accountant-invites/accept, with a session and no token). It creates no account.
  '/v1/clients/invites/:grantId/accept',
  '/v1/clients/invites/{grantId}/accept',
  '/v1/clients/invites/:grantId/decline',
  '/v1/clients/invites/{grantId}/decline',
  // BAR-46 (G4), deliberately: a signed-in person accepts a team invitation sent to their own verified address, as their own
  // linked Barmajiyat uid. It creates no account.
  '/v1/team/invites/:id/accept',
  '/v1/team/invites/{id}/accept',
  // MUT-1240: the signed-out Ask opens a support thread with an address; it creates no account.
  '/v1/support/public',
  // MUT-834: a handover request names an existing co-owner; it creates no account.
  '/v1/profiles/:profileId/handover',
  '/v1/profiles/{profileId}/handover',
  '/v1/owner-invites/:inviteId/accept-handover',
  '/v1/owner-invites/{inviteId}/accept-handover',
  '/v1/owner-invites/:inviteId/decline-handover',
  '/v1/owner-invites/{inviteId}/decline-handover',
]);
const isReviewed = (p: string) => REVIEWED_SELF_SERVICE_PATHS.has(p) || FIRM_INVITATION_PATHS.includes(p);
/**
 * The operator surface: /admin/ (the token) and, since MUT-459 (ADR-212), /v1/operator/ (a signed-in operator; 404 for
 * everyone else). Its signup-review routes decide on someone else's signup; they open no door to anyone.
 */
const isOperatorSurface = (path: string) => path.startsWith('/admin/') || path.startsWith('/v1/operator/');

function inventory() {
  const app = createApp({
    store: new MemoryLedgerStore(),
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1),
    adminToken: 'x'.repeat(32),
    keyEnvironment: 'test',
    version: 'test',
  });
  return app;
}

describe('no self-registration route exists (MUT-37)', () => {
  it('the router has no signup, invite or reset path outside /admin/', () => {
    const paths = [...new Set(inventory().routes.map((r) => r.path))];
    expect(paths.length).toBeGreaterThan(50);
    const offenders = paths.filter((p) => !isOperatorSurface(p) && !isReviewed(p) && FORBIDDEN.test(p));
    expect(offenders).toEqual([]);
  });

  it('the published contract has no signup, invite or reset path outside /admin/', async () => {
    const doc = (await (await inventory().request('/openapi.json')).json()) as { paths: Record<string, unknown> };
    const paths = Object.keys(doc.paths);
    expect(paths.length).toBeGreaterThan(50);
    const offenders = paths.filter((p) => !isOperatorSurface(p) && !isReviewed(p) && FORBIDDEN.test(p));
    expect(offenders).toEqual([]);
  });

  it('the operator surface is where account creation lives', async () => {
    const doc = (await (await inventory().request('/openapi.json')).json()) as { paths: Record<string, unknown> };
    expect(Object.keys(doc.paths)).toContain('/admin/v1/users');
  });

  /**
   * MUT-235 (ADR-088): the only operations anyone can call without a credential
   * are signing in and redeeming an operator-issued setup link. A new public
   * operation — a signup, an invite, a "forgot password" — fails this test.
   */
  // MUT-287 (MUT-285 D3, ADR-097 §7): GET /v1/public/fx-rates is public market data for the signed-out portal, read-only and rate-limited; it creates no account.
  // MUT-360 (ADR-165): the Stripe webhook is public too; its credential is Stripe-Signature, and it creates no user account.
  // MUT-359 (D19): so is Resend's bounce webhook; its credential is the Svix signature, and it only suppresses addresses.
  // MUT-366 (ADR-159): signup and recovery. Both only mail a link that ends on the setup-link redeem; neither signs anyone in.
  // MUT-368 (D1): GET /v1/self-service says which of those two doors this server opens; it reads config, nothing else.
  // MUT-115 (A5, ADR-190): passkey sign-in, cookie and device, and the challenge it starts from. A passkey is added only
  // by a signed-in person; none of the three creates an account or resets a password.
  it('the public operations are exactly sign-in (password and passkey), the setup-link pair, signup and recovery and their doors, the public FX snapshot and the Stripe and Resend webhooks', async () => {
    const doc = (await (await inventory().request('/openapi.json')).json()) as {
      paths: Record<string, Record<string, { security?: unknown[] }>>;
    };
    const publicOperations = Object.entries(doc.paths)
      .filter(([path]) => path.startsWith('/v1/'))
      .flatMap(([path, methods]) => Object.entries(methods).map(([method, op]) => ({ key: `${method.toUpperCase()} ${path}`, security: op.security })))
      .filter((op) => Array.isArray(op.security) && op.security.length === 0)
      .map((op) => op.key)
      .sort();
    expect(publicOperations).toEqual([
      // MUT-595 (ADR-254 D1, DF1): Sign in with Malafat. It creates an account only from a Malafat-verified person, at
      // consent, and links an existing one only after that account's own password or passkey (D4).
      'GET /v1/auth/malafat/callback',
      'GET /v1/auth/malafat/office',
      'GET /v1/auth/malafat/start',
      // MUT-1435: the link in a document mail; its signature is the credential, it serves one PDF and creates no account.
      'GET /v1/document-links/{organizationId}/{documentId}/{copyIndex}/{expires}/{signature}',
      // MUT-1739: the 10-minute link Malafat opens a document's PDF with; its signature is the credential and it creates no account.
      'GET /v1/document-views/{organizationId}/{documentId}/{expires}/{signature}',
      // MUT-571 (ADR-264): the Tax Authority sends the browser back here after sign-in; it trusts only its signed state
      // and creates no account.
      'GET /v1/issuing/tax-authority/callback',
      'GET /v1/join/{code}',
      // MUT-2211 (ADR-672): a list export's file; its credential is the ticket the signed-in POST minted, as a period download. Creates no account.
      'GET /v1/list-exports/stream',
      'GET /v1/partner-terms',
      'GET /v1/plans', // MUT-950: the plans' limits, public data
      'GET /v1/public/fx-rates',
      'GET /v1/self-service',
      'POST /v1/account-recovery',
      'POST /v1/account-setup',
      'POST /v1/account-setup/check',
      // MUT-710 (ADR-274): the second step of a sign-in or setup link already begun. Its credential is the challenge token
      // the first step returned; it creates no account.
      // MUT-765: a provisioned link's claim code, checked before the password; it creates no account.
      'POST /v1/account-setup/claim-code',
      'POST /v1/account-setup/two-factor',
      // MUT-559 (ADR-245): the accountant invite's check, and signing up from it.
      'POST /v1/accountant-invites/check',
      'POST /v1/accountant-invites/waiting',
      'POST /v1/accountant-invites/signup',
      // BAR-38: Sign in with Barmajiyat Identity; links only an existing account by proof of control, creates none.
      'POST /v1/auth/identity',
      'POST /v1/auth/identity/link',
      'POST /v1/auth/identity/link/code',
      // BAR-77: the portal reports a passkey sign-in that did not finish; a coarse browser family goes to analytics, same-site only, and it creates no account.
      'POST /v1/auth/identity/passkey-ceremony',
      'POST /v1/auth/identity/signup',
      'POST /v1/auth/malafat/consent',
      'POST /v1/auth/malafat/exchange',
      'POST /v1/auth/malafat/link',
      // MUT-835: the second step of linking Malafat while two-step sign-in is on.
      'POST /v1/auth/malafat/link/two-factor',
      'POST /v1/billing/stripe/webhook',
      // MUT-2224: a business paper's public link; the token in the body is the credential, behind its per-address view budget. Creates no account.
      'POST /v1/business-paper-links/view',
      'POST /v1/device-sessions',
      // MUT-1044 (ADR-378): with DEVICE_SIGNUP on, a create ask's code creates the account here (the mailbox proved it).
      'POST /v1/device-sessions/code',
      'POST /v1/device-sessions/passkey',
      'POST /v1/device-sessions/two-factor', // MUT-710: the device sign-in's second step
      // MUT-618 (ADR-256): asking for an emailed sign-in code, portal and phone. Mails only an existing account, except
      // MUT-1044's create ask from the phone (a `partnerCode`, DEVICE_SIGNUP on), which mails an address with no account
      // the code that creates it; budgets, the sign-up domain screen and a server-wide mail cap stand in for Turnstile.
      'POST /v1/device-sign-in-codes',
      // MUT-1073: the Cloudflare Email Worker's raw mail, HMAC-signed; files receipts for verified senders only, creates no account.
      'POST /v1/email/inbound',
      'POST /v1/email/resend/webhook',
      // MUT-1902: an employee's Form 101 (the invitation's token, then its own signed session; never an account).
      'POST /v1/form-101/attachments',
      'POST /v1/form-101/attachments/complete',
      'POST /v1/form-101/attachments/reuse',
      'POST /v1/form-101/code',
      'POST /v1/form-101/download',
      'POST /v1/form-101/draft',
      'POST /v1/form-101/hello',
      'POST /v1/form-101/lock',
      'POST /v1/form-101/missing',
      'POST /v1/form-101/new-version',
      'POST /v1/form-101/parts/{part}/confirm',
      'POST /v1/form-101/passcode',
      'POST /v1/form-101/sign-in',
      'POST /v1/form-101/versions',
      // MUT-306 (D3, D10): a firm invitation's check, and a new address's account from it (the mailed link proves it).
      'POST /v1/invitations/check',
      'POST /v1/invitations/redeem',
      // MUT-1176 (ADR-737): a partner app's device trades the owner's 10-minute pairing code for its token; rate limited,
      // 404 while ISSUING_DEVICES is off, and it creates no account.
      'POST /v1/issuing-device/pair',
      // MUT-615: the opt-out page of a reminder mail category. It switches one category for the person its token names; no account.
      'POST /v1/list-exports/stream', // MUT-2211: the same ticket-gated stream, for the phone
      // MUT-2052: where a campaign mail's link leads. It records the open; no account.
      'POST /v1/mail-links/{token}',
      'POST /v1/mail-preferences/accountant-messages',
      'POST /v1/mail-preferences/accountant-messages/unsubscribe',
      'POST /v1/mail-preferences/category',
      // MUT-535 (D8): the monthly summary's opt-out page. It switches one mail for the person its signed token names; no account.
      'POST /v1/mail-preferences/marketing-off', // MUT-2053: the weekly guide's opt-out page, "Stop all marketing mail"; no account.
      'POST /v1/mail-preferences/monthly-summary',
      // ADR-279: promotional mail's opt-out page and the one-click unsubscribe. They only switch mail; no account.
      'POST /v1/mail-preferences/offers',
      'POST /v1/mail-preferences/unsubscribe',
      // MUT-1098 (ADR-387): a co-owner invite's check, decline and signup (the token in the body). Signup creates an
      // account only for the invited address a main owner typed, with Turnstile and the terms.
      'POST /v1/owner-invites/check',
      'POST /v1/owner-invites/decline',
      'POST /v1/owner-invites/signup',
      'POST /v1/passkey-challenges',
      // MUT-314 (ADR-248): a period download's stream; its credential is the ticket in the body. Creates no account.
      'POST /v1/period-downloads/stream',
      // MUT-2010 / MUT-2214: a customer's quote page (view, accept and PDF); the link's token in the body is the credential, behind the
      // token's view budget and the accept budget, same origin only. Accepting records a name on the quote; it creates no account.
      'POST /v1/quote-links/accept',
      'POST /v1/quote-links/pdf',
      'POST /v1/quote-links/request-changes',
      'POST /v1/quote-links/view',
      // MUT-1072: a receipts-by-email sender's confirm link (the token in the body, 72 h, single use). Creates no account.
      'POST /v1/receipt-email/verify',
      'POST /v1/sessions',
      'POST /v1/sessions/code',
      'POST /v1/sessions/passkey',
      'POST /v1/sessions/two-factor', // MUT-710: the portal sign-in's second step
      // MUT-560 (ADR-247): a share link's visitor. No account is created and no one is signed in: a viewer token opens
      // only the link's period, through these routes.
      'POST /v1/share-links/check',
      'POST /v1/share-links/download-ticket',
      'POST /v1/share-links/entries',
      'POST /v1/share-links/expense-receipts',
      'POST /v1/share-links/summary',
      'POST /v1/share-links/unlock',
      'POST /v1/sign-in-codes',
      'POST /v1/signups',
      // MUT-665 (ADR-364): a client opens a live statement with the link's token in the body; no account, no sign-in.
      // MUT-1436: the SMS provider's delivery receipt, HMAC-signed over the raw body; moves a delivery row, creates no account.
      'POST /v1/sms/dlr',
      'POST /v1/statement-links/pay-event', // MUT-2274: the statement page's beacon; the link's token, same origin and the address's budget; it records an analytics event and creates no account
      'POST /v1/statement-links/pdf',
      'POST /v1/statement-links/view',
      // MUT-1240 (ADR-470): the signed-out Ask for help (Turnstile, ip limit); it opens a thread, never an account.
      'POST /v1/support/public',
      // MUT-710 (D5): resends the second step's emailed code for a challenge token; mails only that challenge's person.
      'POST /v1/two-factor/email-code',
      // MUT-993 (ADR-396): an employee's upload link; the token in the body opens one employee's uploads, no account.
      'POST /v1/upload-links/check',
      'POST /v1/upload-links/uploads',
      'POST /v1/upload-links/uploads/complete',
      'PUT /v1/form-101/parts/{part}',
    ]);
  });

  it('the reviewed exceptions are exactly the two self-service doors', () => {
    const paths = new Set(inventory().routes.map((r) => r.path));
    expect([...REVIEWED_SELF_SERVICE_PATHS].filter((p) => !p.includes('{')).every((p) => paths.has(p))).toBe(true);
    expect(paths.has('/v1/account-recovery')).toBe(true);
  });

  /** MUT-366 (ADR-159 §7): signup stays shut until the operator opens it; recovery is never behind the switch. */
  it('signup answers 404 while SELF_SIGNUP_ENABLED is off (the default)', async () => {
    const res = await inventory().request('/v1/signups', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost' },
      body: JSON.stringify({ email: 'someone@studio.example', locale: 'en', turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX' }),
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('NOT_FOUND');
  });

  /**
   * MUT-1044 (ADR-378) replaces "the phone's code never creates an account" with: only behind DEVICE_SIGNUP. Off (the
   * default), a create ask for an unknown address mails nothing and no code creates anyone.
   */
  it('the phone creates no account while DEVICE_SIGNUP is off (the default)', async () => {
    const store = new MemoryLedgerStore();
    const app = createApp({ store, logger: pino({ level: 'silent' }), rateLimiter: new SlidingWindowRateLimiter(1000), adminToken: 'x'.repeat(32), keyEnvironment: 'test', version: 'test' });
    const email = 'stranger@studio.example';
    const asked = await app.request('/v1/device-sign-in-codes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, locale: 'ar', partnerCode: 'ABCDEFGHJK' }) });
    expect(asked.status).toBe(202);
    for (const code of ['000000', '123456', '999999']) {
      const res = await app.request('/v1/device-sessions/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, code }) });
      expect(res.status).toBe(401);
    }
    expect(await store.users.findByEmail(email)).toBeNull();
  }, 10_000); // the default floors: 1.5 s plus the 2 s screen budget on a create ask
});
