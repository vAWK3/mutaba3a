import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PLAN_LIMITS } from '../billing/plans.js';
import { sessionDigest } from '../auth/sessions.js';
import type { EmailReceiptsConfig } from '../routes/receipt-email.js';
import { ADMIN, get, harness, json, passwordSignIn, person, post, read, SAME_ORIGIN, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1072 (epic MUT-1067): receipts-by-email senders. The door (flag, grant, all-paid), adding with a mailed link,
 * one address per account (Gmail folded), refused addresses, the 10-address limit, Starter, the add and mail budgets,
 * confirm / already / expired / in use, the account email, re-pointing, removal, the accountant path and losing access,
 * and Idempotency-Key replay.
 */
const HOUR = 3_600_000;
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const ON: EmailReceiptsConfig = { on: true, allPaid: true };

const add = (h: Harness, token: string, body: unknown, key: string = randomUUID()) => h.app.request('/v1/receipt-email/senders', json(body, withSession(token, { ...SAME_ORIGIN, 'Idempotency-Key': key })));
const view = async (h: Harness, token: string, query = ''): Promise<Loose> => read(await get(h, `/v1/receipt-email${query}`, token));
const verify = (h: Harness, token: string) => h.app.request('/v1/receipt-email/verify', json({ token }, SAME_ORIGIN));
const resend = (h: Harness, token: string, id: string) => h.app.request(`/v1/receipt-email/senders/${id}/resend`, json({}, withSession(token)));
const patch = (h: Harness, token: string, id: string, profileId: string) => h.app.request(`/v1/receipt-email/senders/${id}`, json({ profileId }, withSession(token), 'PATCH'));
const remove = (h: Harness, token: string, id: string) => h.app.request(`/v1/receipt-email/senders/${id}`, { method: 'DELETE', headers: withSession(token) });

/** The token of the last verification link mailed to `email`. */
function linkTokenFor(h: Harness, email: string): string {
  const token = h.outbox.list({ to: email }).at(-1)?.text.match(/verify-sender#t=([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error(`no verification link to ${email}`);
  return token;
}

async function signedIn(h: Harness, tier: 'SOLO' | 'BUSINESS' | 'FIRM' | null = 'SOLO') {
  const p = await person(h);
  if (tier) expect((await h.app.request('/admin/v1/billing/grants', json({ userId: p.id, tier, reason: 'MUT-1072 test' }, ADMIN))).status).toBe(201);
  const token = await passwordSignIn(h, p.email, p.password);
  const [membership] = await h.store.memberships.listByUser(p.id);
  return { ...p, token, organizationId: membership!.organizationId };
}

/** Marks the person's sign-in email verified (the memory store's row; signup does this through its link). */
function verifyAccountEmail(h: Harness, userId: string) {
  (h.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people.get(userId)!.emailVerifiedAt = h.clock.now;
}

/** An ACTIVE accountant grant on the owner's profile, written through the store (the invite flow has its own suite). */
async function grantAccountant(h: Harness, organizationId: string, ownerId: string, accountant: { id: string; email: string }) {
  const tokenDigest = sessionDigest(PEPPER, randomUUID());
  const invited = await h.store.accountantGrants.invite({ organizationId, inviteEmail: accountant.email, locale: 'en', invitedByUserId: ownerId, tokenDigest, at: h.clock.now, expiresAt: new Date(h.clock.now.getTime() + 24 * HOUR), max: 5, auditFor: () => [] });
  expect(invited.kind).toBe('created');
  const accepted = await h.store.accountantGrants.accept({ tokenDigest, accountantUserId: accountant.id, at: h.clock.now, auditFor: () => [] });
  expect(accepted?.kind).toBe('accepted');
  return accepted!.kind === 'accepted' ? accepted!.grant : null;
}

describe('MUT-1072 the door', () => {
  it('404 on every route while EMAIL_RECEIPTS is off', async () => {
    const h = harness();
    const p = await signedIn(h);
    expect((await get(h, '/v1/receipt-email', p.token)).status).toBe(404);
    expect((await add(h, p.token, { email: 'rana@studio.ps', profileId: p.organizationId })).status).toBe(404);
    expect((await verify(h, 'x'.repeat(24))).status).toBe(404);
  });

  it('stage 2: only a person with the email_receipts grant gets in', async () => {
    const h = harness({ emailReceipts: { on: true, allPaid: false } });
    const p = await signedIn(h);
    expect((await get(h, '/v1/receipt-email', p.token)).status).toBe(404);
    await h.store.features.grant({ userId: p.id, feature: 'email_receipts', at: h.clock.now, grantedBy: 'test', audit: [] });
    expect((await get(h, '/v1/receipt-email', p.token)).status).toBe(200);
  });

  it('a signed-out caller gets 401', async () => {
    const h = harness({ emailReceipts: ON });
    expect((await h.app.request('/v1/receipt-email', { headers: SAME_ORIGIN })).status).toBe(401);
  });
});

describe('MUT-1077 the first-run card', () => {
  it('is not seen until the person dismisses it; dismissing twice changes nothing; the flag follows the person', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h, 'SOLO');
    expect(await view(h, p.token)).toMatchObject({ introSeen: false });
    const first = await post(h, '/v1/receipt-email/intro-seen', p.token);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ introSeen: true });
    const kept = await h.store.receiptEmailSenders.introSeenOf(p.id);
    expect(kept).not.toBeNull();
    await post(h, '/v1/receipt-email/intro-seen', p.token);
    expect(await h.store.receiptEmailSenders.introSeenOf(p.id)).toEqual(kept);
    expect(await view(h, p.token)).toMatchObject({ introSeen: true });
  });

  it('answers 404 where receipts by email is off', async () => {
    const h = harness({ emailReceipts: { on: true, allPaid: false } });
    const p = await signedIn(h);
    const res = await post(h, '/v1/receipt-email/intro-seen', p.token);
    expect(res.status).toBe(404);
  });
});

describe('MUT-1141 the account switch', () => {
  const put = (h: Harness, token: string, body: unknown) => h.app.request('/v1/receipt-email/enabled', json(body, withSession(token, SAME_ORIGIN), 'PUT'));

  it('is on by default; off and on again follow the person; repeating changes nothing', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h, 'SOLO');
    expect(await view(h, p.token)).toMatchObject({ enabled: true });
    const off = await put(h, p.token, { enabled: false });
    expect(off.status).toBe(200);
    expect(await off.json()).toEqual({ enabled: false });
    expect((await put(h, p.token, { enabled: false })).status).toBe(200);
    expect(await view(h, p.token)).toMatchObject({ enabled: false });
    expect(await h.store.receiptEmailSenders.enabledOf(p.id)).toBe(false);
    expect(await (await put(h, p.token, { enabled: true })).json()).toEqual({ enabled: true });
    expect(await view(h, p.token)).toMatchObject({ enabled: true });
  });

  it('is per person: one account off leaves another on', async () => {
    const h = harness({ emailReceipts: ON });
    const a = await signedIn(h, 'SOLO');
    const b = await signedIn(h, 'SOLO');
    await put(h, a.token, { enabled: false });
    expect(await view(h, b.token)).toMatchObject({ enabled: true });
  });

  it('needs no paid plan to switch off, refuses a bad body, answers 404 where the feature is off and 401 signed out', async () => {
    const h = harness({ emailReceipts: ON });
    const starter = await signedIn(h, null);
    expect((await put(h, starter.token, { enabled: false })).status).toBe(200);
    expect((await put(h, starter.token, { enabled: 'no' })).status).toBe(422);
    expect((await put(h, starter.token, {})).status).toBe(422);
    expect((await h.app.request('/v1/receipt-email/enabled', json({ enabled: false }, SAME_ORIGIN, 'PUT'))).status).toBe(401);
    const gated = harness({ emailReceipts: { on: true, allPaid: false } });
    const p = await signedIn(gated, 'SOLO');
    expect((await put(gated, p.token, { enabled: false })).status).toBe(404);
    const dark = harness();
    const q = await signedIn(dark, 'SOLO');
    expect((await put(dark, q.token, { enabled: false })).status).toBe(404);
  });
});

describe('MUT-1072 GET /v1/receipt-email', () => {
  it('the address, the cap of the payer’s plan (Solo 50) and no senders until the account email is verified', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h, 'SOLO');
    expect(await view(h, p.token)).toMatchObject({ address: 'receipts@mtb3a.cloud', senders: [], maxSenders: 10, available: true, month: { used: 0, cap: 50 }, lastReceivedAt: null, gmailConfirmations: [], introSeen: false });
  });

  it('Business 200, Firm 1000; Starter (no plan) is not available, cap 0', async () => {
    const h = harness({ emailReceipts: ON });
    expect((await view(h, (await signedIn(h, 'BUSINESS')).token)).month.cap).toBe(200);
    expect((await view(h, (await signedIn(h, 'FIRM')).token)).month.cap).toBe(1000);
    const free = await view(h, (await signedIn(h, null)).token);
    expect(free).toMatchObject({ available: false, month: { cap: 0 } });
  });

  it('the account email: a verified sender on the first read, pointing to the personal profile; can’t be removed, can be re-pointed', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h);
    verifyAccountEmail(h, p.id);
    const first = await view(h, p.token);
    expect(first.senders).toEqual([expect.objectContaining({ email: p.email, isAccountEmail: true, status: 'verified', profileId: p.organizationId, mine: true, addedBy: null })]);
    expect((await view(h, p.token)).senders).toHaveLength(1);
    const res = await remove(h, p.token, first.senders[0].id);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('ACCOUNT_EMAIL');
    expect((await patch(h, p.token, first.senders[0].id, p.organizationId)).status).toBe(200);
  });
});

describe('MUT-1072 adding and confirming', () => {
  it('adds a pending address, mails a 72-hour link, and the link confirms it once', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h);
    const res = await add(h, p.token, { email: ' Rana.Saleh@Studio.PS ', profileId: p.organizationId, locale: 'ar' });
    expect(res.status).toBe(201);
    const sender = await read(res);
    expect(sender).toMatchObject({ email: 'rana.saleh@studio.ps', status: 'pending', profileId: p.organizationId, isAccountEmail: false, mine: true });
    const mail = h.outbox.list({ to: 'rana.saleh@studio.ps' }).at(-1)!;
    expect(mail.subject).toContain('rana.saleh@studio.ps');
    const token = linkTokenFor(h, 'rana.saleh@studio.ps');

    expect(await read(await verify(h, token))).toEqual({ state: 'confirmed', email: 'rana.saleh@studio.ps', profileName: expect.any(String) });
    expect(await read(await verify(h, token))).toMatchObject({ state: 'already' });
    expect((await view(h, p.token)).senders).toEqual([expect.objectContaining({ id: sender.id, status: 'verified' })]);
  });

  it('an unknown link is 404; a cross-site confirm is refused', async () => {
    const h = harness({ emailReceipts: ON });
    expect((await verify(h, 'unknown-token-unknown-token')).status).toBe(404);
    const res = await h.app.request('/v1/receipt-email/verify', json({ token: 'unknown-token-unknown-token' }, { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }));
    expect(res.status).toBe(403);
  });

  it('after 72 hours the link answers expired; Resend mails a new one and the old stops working', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h);
    const sender = await read(await add(h, p.token, { email: 'rana@studio.ps', profileId: p.organizationId }));
    const old = linkTokenFor(h, 'rana@studio.ps');
    h.clock.now = new Date(h.clock.now.getTime() + 72 * HOUR);
    expect(await read(await verify(h, old))).toMatchObject({ state: 'expired' });
    // Three days on, the first session has ended: sign in again.
    const token = await passwordSignIn(h, p.email, p.password);
    expect((await view(h, token)).senders[0].status).toBe('expired');
    expect((await resend(h, token, sender.id)).status).toBe(200);
    const fresh = linkTokenFor(h, 'rana@studio.ps');
    expect(fresh).not.toBe(old);
    expect((await verify(h, old)).status).toBe(404);
    expect(await read(await verify(h, fresh))).toMatchObject({ state: 'confirmed' });
    // Confirmed: nothing to resend.
    expect((await resend(h, token, sender.id)).status).toBe(409);
  });

  it('three verification mails a day per address: the add plus two resends; the fourth is 429 and the link stays', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h);
    const sender = await read(await add(h, p.token, { email: 'rana@studio.ps', profileId: p.organizationId }));
    expect((await resend(h, p.token, sender.id)).status).toBe(200);
    expect((await resend(h, p.token, sender.id)).status).toBe(200);
    const kept = linkTokenFor(h, 'rana@studio.ps');
    const limited = await resend(h, p.token, sender.id);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    expect(await read(await verify(h, kept))).toMatchObject({ state: 'confirmed' });
  });

  it('five adds an hour per account; the sixth is 429', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h);
    for (let i = 0; i < 5; i += 1) expect((await add(h, p.token, { email: `rana${'x'.repeat(i)}@studio.ps`, profileId: p.organizationId })).status).toBe(201);
    expect((await add(h, p.token, { email: 'other@studio.ps', profileId: p.organizationId })).status).toBe(429);
    h.clock.now = new Date(h.clock.now.getTime() + HOUR + 1000);
    expect((await add(h, p.token, { email: 'other@studio.ps', profileId: p.organizationId })).status).toBe(201);
  });

  it('at most 10 live addresses (422 SENDER_LIMIT)', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h);
    for (let i = 0; i < 10; i += 1) {
      if (i > 0 && i % 5 === 0) h.clock.now = new Date(h.clock.now.getTime() + HOUR + 1000);
      expect((await add(h, p.token, { email: `rana${'x'.repeat(i)}@studio.ps`, profileId: p.organizationId })).status).toBe(201);
    }
    h.clock.now = new Date(h.clock.now.getTime() + HOUR + 1000);
    const res = await add(h, p.token, { email: 'eleven@studio.ps', profileId: p.organizationId });
    expect(res.status).toBe(422);
    expect(await read(res)).toMatchObject({ error: { code: 'SENDER_LIMIT', details: { max: 10 } } });
  });

  it('refuses disposable and our own addresses (422 SENDER_ADDRESS_REFUSED)', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h);
    for (const email of ['receipts@mtb3a.cloud', 'receipts@mtb3a.com', 'info@mtb3a.com', 'someone@mailinator.com']) {
      const res = await add(h, p.token, { email, profileId: p.organizationId });
      expect(res.status).toBe(422);
      expect((await read(res)).error.code).toBe('SENDER_ADDRESS_REFUSED');
    }
  });

  it('Starter: 403 PLAN_REQUIRED and nothing is added', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h, null);
    const res = await add(h, p.token, { email: 'rana@studio.ps', profileId: p.organizationId });
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('PLAN_REQUIRED');
    expect(await h.store.receiptEmailSenders.listForUser(p.id)).toEqual([]);
  });

  it('a Malafat-connected profile counts as Firm (MUT-1722): the address is added and the screen shows the Firm cap', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h, null);
    await h.store.integrations.connect({ organizationId: p.organizationId, provider: 'MALAFAT', externalTenantId: 't-malafat-1', displayName: 'Firm', connectedByApiKeyId: null, at: h.clock.now } as Loose);
    const res = await add(h, p.token, { email: 'rana@studio.ps', profileId: p.organizationId });
    expect(res.status).toBe(201);
    const shown = await view(h, p.token, `?profileId=${p.organizationId}`);
    expect(shown.available).toBe(true);
    expect(shown.month.cap).toBe(PLAN_LIMITS.firm.emailReceiptsPerMonth);
  });

  it('a profile that isn’t yours is 404, as if it didn’t exist', async () => {
    const h = harness({ emailReceipts: ON });
    const [p, other] = [await signedIn(h), await signedIn(h)];
    expect((await add(h, p.token, { email: 'rana@studio.ps', profileId: other.organizationId })).status).toBe(404);
  });

  it('replaying the Idempotency-Key answers the first result and mails nothing more', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h);
    const key = randomUUID();
    const body = { email: 'rana@studio.ps', profileId: p.organizationId };
    const first = await add(h, p.token, body, key);
    const again = await add(h, p.token, body, key);
    expect(again.status).toBe(first.status);
    expect(again.headers.get('idempotent-replayed')).toBe('true');
    expect(await read(again)).toEqual(await read(first));
    expect(h.outbox.list({ to: 'rana@studio.ps' })).toHaveLength(1);
    expect(await h.store.receiptEmailSenders.listForUser(p.id)).toHaveLength(1);
  });
});

describe('MUT-1072 one address, one account', () => {
  it('409 SENDER_TAKEN once another account confirmed it (Gmail dots and +tags folded), without naming the account', async () => {
    const h = harness({ emailReceipts: ON });
    const [a, b] = [await signedIn(h), await signedIn(h)];
    await add(h, a.token, { email: 'rana.saleh@gmail.com', profileId: a.organizationId });
    await verify(h, linkTokenFor(h, 'rana.saleh@gmail.com'));
    const res = await add(h, b.token, { email: 'RanaSaleh+shop@googlemail.com', profileId: b.organizationId });
    expect(res.status).toBe(409);
    const body = await read(res);
    expect(body.error.code).toBe('SENDER_TAKEN');
    expect(JSON.stringify(body)).not.toContain(a.email);
  });

  it('an unconfirmed add holds nothing: the real owner adds and confirms; the other link then answers in_use', async () => {
    const h = harness({ emailReceipts: ON });
    const [squatter, owner] = [await signedIn(h), await signedIn(h)];
    await add(h, squatter.token, { email: 'rana@studio.ps', profileId: squatter.organizationId });
    const squatterLink = linkTokenFor(h, 'rana@studio.ps');
    expect((await add(h, owner.token, { email: 'rana@studio.ps', profileId: owner.organizationId })).status).toBe(201);
    expect(await read(await verify(h, linkTokenFor(h, 'rana@studio.ps')))).toMatchObject({ state: 'confirmed' });
    expect(await read(await verify(h, squatterLink))).toMatchObject({ state: 'in_use' });
  });

  it('adding an address you already have answers it as it is (200)', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h);
    const first = await read(await add(h, p.token, { email: 'rana@studio.ps', profileId: p.organizationId }));
    const again = await add(h, p.token, { email: 'RANA@studio.ps', profileId: p.organizationId });
    expect(again.status).toBe(200);
    expect((await read(again)).id).toBe(first.id);
  });
});

describe('MUT-1072 the accountant path', () => {
  async function setUp() {
    const h = harness({ emailReceipts: ON, accountantAccess: true });
    const owner = await signedIn(h, 'SOLO');
    const accountant = await signedIn(h, null);
    const grant = await grantAccountant(h, owner.organizationId, owner.id, accountant);
    return { h, owner, accountant, grant: grant! };
  }

  it('adds an address of their own for a client’s profile they hold a grant on; the client’s plan decides', async () => {
    const { h, owner, accountant } = await setUp();
    const res = await add(h, accountant.token, { email: 'hadi@books.ps', profileId: owner.organizationId });
    expect(res.status).toBe(201);
    const sender = await read(res);
    await verify(h, linkTokenFor(h, 'hadi@books.ps'));
    // The accountant's view of that client: only their own addresses for it, and the client's month.
    expect(await view(h, accountant.token, `?profileId=${owner.organizationId}`)).toMatchObject({ available: true, month: { cap: 50 }, senders: [expect.objectContaining({ id: sender.id, mine: true, status: 'verified' })] });
    // The owner sees it, added by the accountant, and may remove it.
    const ownerView = await view(h, owner.token);
    expect(ownerView.senders).toEqual([expect.objectContaining({ id: sender.id, mine: false, addedBy: { name: 'Basel Sader' } })]);
    // The owner can't re-point someone else's address.
    expect((await patch(h, owner.token, sender.id, owner.organizationId)).status).toBe(404);
    expect((await remove(h, owner.token, sender.id)).status).toBe(204);
    expect(await h.store.receiptEmailSenders.getById(sender.id)).toBeNull();
  });

  it('a profile they hold no grant on is 404', async () => {
    const { h, accountant } = await setUp();
    const stranger = await signedIn(h);
    expect((await add(h, accountant.token, { email: 'hadi@books.ps', profileId: stranger.organizationId })).status).toBe(404);
  });

  it('the grant ending pauses the address on the next read; after a new grant it waits until they add it again (MUT-2781)', async () => {
    const { h, owner, accountant, grant } = await setUp();
    const sender = await read(await add(h, accountant.token, { email: 'hadi@books.ps', profileId: owner.organizationId }));
    await verify(h, linkTokenFor(h, 'hadi@books.ps'));
    expect(await h.store.accountantGrants.revoke({ organizationId: owner.organizationId, grantId: grant.id, at: h.clock.now, auditFor: () => [] })).toBeTruthy();
    const paused = (await view(h, accountant.token)).senders.find((s: Loose) => s.id === sender.id);
    expect(paused).toMatchObject({ status: 'paused', pausedReason: 'no_access' });
    expect(await h.store.receiptEmailSenders.findVerifiedByKey('hadi@books.ps')).toBeNull();

    await grantAccountant(h, owner.organizationId, owner.id, accountant);
    expect((await view(h, accountant.token)).senders.find((s: Loose) => s.id === sender.id)).toMatchObject({ status: 'paused' });
    const again = await add(h, accountant.token, { email: 'hadi@books.ps', profileId: owner.organizationId });
    expect(again.status).toBe(200);
    expect(await read(again)).toMatchObject({ id: sender.id, status: 'verified', pausedReason: null });
    expect((await view(h, accountant.token)).senders.filter((s: Loose) => s.email === 'hadi@books.ps')).toHaveLength(1);
  });

  it('an address paused for one business and live for another is answered as it is, not as taken (MUT-2781)', async () => {
    const { h, owner, accountant, grant } = await setUp();
    await add(h, accountant.token, { email: 'hadi@books.ps', profileId: owner.organizationId });
    await verify(h, linkTokenFor(h, 'hadi@books.ps'));
    await h.store.accountantGrants.revoke({ organizationId: owner.organizationId, grantId: grant.id, at: h.clock.now, auditFor: () => [] });
    await view(h, accountant.token);
    const own = await h.store.receiptEmailSenders.add({ userId: accountant.id, organizationId: accountant.organizationId, email: 'hadi@books.ps', emailKey: 'hadi@books.ps', tokenDigest: null, tokenExpiresAt: null, at: h.clock.now, max: 10, locale: 'en', verified: true, isAccountEmail: false });
    if (own.kind !== 'created') throw new Error(own.kind);

    await grantAccountant(h, owner.organizationId, owner.id, accountant);
    const again = await add(h, accountant.token, { email: 'hadi@books.ps', profileId: owner.organizationId });
    expect(again.status).toBe(200);
    expect(await read(again)).toMatchObject({ id: own.sender.id, status: 'verified' });
  });

  it('with ACCOUNTANT_ACCESS off, no grant counts', async () => {
    const h = harness({ emailReceipts: ON });
    const owner = await signedIn(h, 'SOLO');
    const accountant = await signedIn(h, null);
    await grantAccountant(h, owner.organizationId, owner.id, accountant);
    expect((await add(h, accountant.token, { email: 'hadi@books.ps', profileId: owner.organizationId })).status).toBe(404);
  });
});

describe('MUT-1072 re-pointing and removing', () => {
  it('points an address at another of your profiles; removes it', async () => {
    const h = harness({ emailReceipts: ON });
    const p = await signedIn(h, 'BUSINESS');
    const created = await h.app.request('/v1/profiles', json({ name: 'Sader Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, withSession(p.token, { ...SAME_ORIGIN, 'Idempotency-Key': randomUUID() })));
    expect(created.status).toBe(201);
    const business = (await read(created)).id as string;
    const sender = await read(await add(h, p.token, { email: 'rana@studio.ps', profileId: p.organizationId }));
    expect(await read(await patch(h, p.token, sender.id, business))).toMatchObject({ profileId: business });
    expect((await remove(h, p.token, sender.id)).status).toBe(204);
    expect((await remove(h, p.token, sender.id)).status).toBe(404);
  });

  it('another account’s address is 404 to you', async () => {
    const h = harness({ emailReceipts: ON });
    const [a, b] = [await signedIn(h), await signedIn(h)];
    const sender = await read(await add(h, a.token, { email: 'rana@studio.ps', profileId: a.organizationId }));
    expect((await remove(h, b.token, sender.id)).status).toBe(404);
    expect((await resend(h, b.token, sender.id)).status).toBe(404);
  });
});
