import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS } from '../legal.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { TRIAL_DAYS } from '../billing/entitlement.js';
import type { TrialEvents, TrialStartedEvent } from '../billing/trial-events.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, DAY, idem, json, person, read, SAME_ORIGIN, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1098 (ADR-387): co-owner invites over HTTP. The accountant harness (memory store and mailer, movable clock, phone
 * sessions) with OWNER_INVITES on; `off()` builds one with it off.
 */

const on = () => accountantHarness({ ownerInvites: true });
const off = () => accountantHarness();

const inviteOwner = (h: AccountantHarness, by: Person, profileId: string, email: string, extra: Record<string, unknown> = {}, headers: Record<string, string> = idem()) =>
  h.app.request(`/v1/profiles/${profileId}/owner-invites`, json({ email, ...extra }, { ...by.auth, ...headers }));
const endInvite = (h: AccountantHarness, by: Person, profileId: string, inviteId: string) =>
  h.app.request(`/v1/profiles/${profileId}/owner-invites/${inviteId}`, { method: 'DELETE', headers: { ...by.auth, ...idem() } });
const check = (h: AccountantHarness, token: string) => h.app.request('/v1/owner-invites/check', json({ token }));
const accept = (h: AccountantHarness, by: Person, token: string) => h.app.request('/v1/owner-invites/accept', json({ token }, { ...by.auth, ...idem() }));
const decline = (h: AccountantHarness, token: string) => h.app.request('/v1/owner-invites/decline', json({ token }));
const signup = (h: AccountantHarness, token: string, extra: Record<string, unknown> = {}) =>
  h.app.request(
    '/v1/owner-invites/signup',
    json({ token, password: 'a-long-enough-password', displayName: 'New Partner', acceptedTermsVersion: CURRENT_TERMS.version, turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX', ...extra }, SAME_ORIGIN),
  );

const mailsTo = (h: AccountantHarness, email: string, template: string) => h.transport.list({ to: email }).filter((m) => m.template === template);

/** The token from the newest owner invite mailed to `email`: it rides in the link's fragment. */
function tokenFor(h: AccountantHarness, email: string): string {
  const mail = mailsTo(h, email, 'owner-invite').at(-1);
  if (!mail) throw new Error(`no owner invite mailed to ${email}`);
  const match = /\/owner-invite#([A-Za-z0-9_-]{43})/.exec(mail.text);
  if (!match) throw new Error('no invite link in the mail');
  return match[1]!;
}

const profileIn = async (h: AccountantHarness, p: Person, id: string): Promise<Loose> => (await read(await h.app.request('/v1/me', { headers: p.auth }))).profiles.find((x: Loose) => x.id === id);

async function mainOwnerWithBusiness(h: AccountantHarness) {
  const owner = await person(h, { displayName: 'Basel Sader' });
  const profileId = await businessOf(h, owner, 'Sader Studio');
  return { owner, profileId };
}

/** The main owner invites `partner`, who accepts: a co-owner. */
async function coOwner(h: AccountantHarness, owner: Person, profileId: string, partner?: Person): Promise<Person> {
  const p = partner ?? (await person(h, { displayName: 'Lina Haddad' }));
  expect((await inviteOwner(h, owner, profileId, p.email)).status).toBe(201);
  expect((await accept(h, p, tokenFor(h, p.email))).status).toBe(200);
  return p;
}

describe('the kill switch (OWNER_INVITES, AC9)', () => {
  it('answers 404 on every owner-invite route while off, and lists no invites', async () => {
    const h = off();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const token = 'A'.repeat(43);
    const responses = [
      await inviteOwner(h, owner, profileId, 'lina@studio.ps'),
      await endInvite(h, owner, profileId, '00000000-0000-4000-8000-000000000001'),
      await check(h, token),
      await accept(h, owner, token),
      await decline(h, token),
      await signup(h, token),
    ];
    expect(responses.map((r) => r.status)).toEqual([404, 404, 404, 404, 404, 404]);
    expect(h.transport.list({ to: 'lina@studio.ps' })).toEqual([]);
    const profile = await profileIn(h, owner, profileId);
    expect(profile.ownerInvites).toBeNull();
    expect(profile.ownerLimit).toBe(3);
  });
});

describe('POST /v1/profiles/{id}/owner-invites', () => {
  it('invites: 201 pending, one mail to the invitee only, and the creator sees the row', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const res = await inviteOwner(h, owner, profileId, ' Lina@Studio.ps ');
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body).toMatchObject({ email: 'lina@studio.ps', kind: 'CO_OWNER', state: 'pending', targetUserId: null });
    expect(JSON.stringify(body)).not.toMatch(/owner-invite#/);
    expect(mailsTo(h, 'lina@studio.ps', 'owner-invite')).toHaveLength(1);
    expect(mailsTo(h, owner.email, 'owner-invite')).toEqual([]);
    const profile = await profileIn(h, owner, profileId);
    expect(profile.ownerInvites).toEqual([expect.objectContaining({ id: body.id, email: 'lina@studio.ps', state: 'pending' })]);
  });

  it.each([
    ['ar', 'دعاك Basel Sader إلى «Sader Studio» على متابعة'],
    ['en', 'Basel Sader invited you to Sader Studio on MTB3A'],
    ['he', 'Basel Sader הזמינו אותך אל Sader Studio ב-MTB3A'],
  ] as const)('mails the invite in %s, the inviter’s language', async (locale, subject) => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    expect((await inviteOwner(h, owner, profileId, `lina.${locale}@studio.ps`, { locale })).status).toBe(201);
    const [mail] = mailsTo(h, `lina.${locale}@studio.ps`, 'owner-invite');
    expect(mail).toMatchObject({ locale, subject });
  });

  it('only the main owner invites (403 NOT_CREATOR); a stranger can’t see the profile (404)', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const partner = await coOwner(h, owner, profileId);
    const res = await inviteOwner(h, partner, profileId, 'omar@studio.ps');
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { reason: 'NOT_CREATOR' } });
    const stranger = await person(h);
    expect((await inviteOwner(h, stranger, profileId, 'omar@studio.ps')).status).toBe(404);
  });

  it('refuses the personal profile, your own address and a throwaway address', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const personal = await inviteOwner(h, owner, owner.personalId, 'lina@studio.ps');
    expect(personal.status).toBe(409);
    expect((await read(personal)).error.details).toEqual({ reason: 'PERSONAL_PROFILE' });
    const self = await inviteOwner(h, owner, profileId, owner.email.toUpperCase());
    expect(self.status).toBe(422);
    expect((await read(self)).error.details).toEqual({ reason: 'SELF_INVITE' });
    for (const email of ['partner@0-mail.com', 'partner@33mail.com']) {
      const res = await inviteOwner(h, owner, profileId, email);
      expect(res.status).toBe(422);
      expect((await read(res)).error.details).toEqual({ reason: 'INVITE_ADDRESS_REFUSED' });
    }
  });

  it('a pending invite holds a seat: two pending fill a profile of three (409 OWNER_LIMIT), an address once (ALREADY_INVITED)', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    expect((await inviteOwner(h, owner, profileId, 'a@studio.ps')).status).toBe(201);
    const dup = await inviteOwner(h, owner, profileId, 'a@studio.ps');
    expect(dup.status).toBe(409);
    expect((await read(dup)).error.details).toEqual({ reason: 'ALREADY_INVITED' });
    expect((await inviteOwner(h, owner, profileId, 'b@studio.ps')).status).toBe(201);
    const full = await inviteOwner(h, owner, profileId, 'c@studio.ps');
    expect(full.status).toBe(409);
    expect((await read(full)).error.details).toEqual({ reason: 'OWNER_LIMIT', limit: 3 });
    expect(h.transport.list({ to: 'c@studio.ps' })).toEqual([]);
  });

  it('refuses an existing owner (ALREADY_OWNER)', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const partner = await coOwner(h, owner, profileId);
    const res = await inviteOwner(h, owner, profileId, partner.email);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toEqual({ reason: 'ALREADY_OWNER' });
  });

  it('replays a retry with the same Idempotency-Key: one invite, one mail', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const key = idem();
    const first = await inviteOwner(h, owner, profileId, 'lina@studio.ps', {}, key);
    const again = await inviteOwner(h, owner, profileId, 'lina@studio.ps', {}, key);
    expect(again.status).toBe(201);
    expect(again.headers.get('Idempotent-Replayed')).toBe('true');
    expect(await read(again)).toEqual(await read(first));
    expect(mailsTo(h, 'lina@studio.ps', 'owner-invite')).toHaveLength(1);
    expect((await inviteOwner(h, owner, profileId, 'lina@studio.ps', {}, {})).status).toBe(422);
  });

  it('allows 20 invites an hour per main owner (429 past it)', async () => {
    const h = accountantHarness({ ownerInvites: true, ownerInviteLimiter: new SlidingWindowRateLimiter(1, 3_600_000) });
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    expect((await inviteOwner(h, owner, profileId, 'a@studio.ps')).status).toBe(201);
    const res = await inviteOwner(h, owner, profileId, 'b@studio.ps');
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBeTruthy();
  });
});

describe('POST /v1/owner-invites/check', () => {
  it('says what the invite is for, with the address masked, and works without a browser origin (the phone)', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    await inviteOwner(h, owner, profileId, 'lina@studio.ps');
    const res = await check(h, tokenFor(h, 'lina@studio.ps'));
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({
      kind: 'CO_OWNER',
      profileName: 'Sader Studio',
      inviterName: 'Basel Sader',
      maskedEmail: 'l***@studio.ps',
      state: 'open',
      expiresAt: new Date(h.now().getTime() + 14 * DAY).toISOString(),
      termsVersion: CURRENT_TERMS.version,
    });
  });

  it('answers an expired invite as expired, and an unknown token 404 INVITE_NOT_FOUND', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    await inviteOwner(h, owner, profileId, 'lina@studio.ps');
    const token = tokenFor(h, 'lina@studio.ps');
    h.setNow(new Date(h.now().getTime() + 15 * DAY));
    expect(await read(await check(h, token))).toMatchObject({ state: 'expired' });
    const unknown = await check(h, 'B'.repeat(43));
    expect(unknown.status).toBe(404);
    expect((await read(unknown)).error.details).toEqual({ reason: 'INVITE_NOT_FOUND' });
  });
});

describe('POST /v1/owner-invites/accept', () => {
  it('makes the exact invited address an owner, and mails the main owner once, in the invite’s language', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const lina = await person(h, { displayName: 'Lina Haddad' });
    await inviteOwner(h, owner, profileId, lina.email, { locale: 'ar' });
    const res = await accept(h, lina, tokenFor(h, lina.email));
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ profileId, profileName: 'Sader Studio' });
    const mine = await profileIn(h, lina, profileId);
    expect(mine).toMatchObject({ owned: true, owners: [expect.objectContaining({ creator: true }), expect.objectContaining({ userId: lina.userId, creator: false })] });
    const notes = mailsTo(h, owner.email, 'owner-invite-accepted');
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ locale: 'ar', subject: 'انضم Lina Haddad إلى «Sader Studio»' });
    expect(notes[0]!.text).toContain(`/p/${profileId}`);
    expect(h.transport.list({ to: lina.email }).filter((m) => m.template === 'owner-invite-accepted')).toEqual([]);
  });

  it('refuses any other signed-in address (403 INVITE_EMAIL_MISMATCH, masked)', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    await inviteOwner(h, owner, profileId, 'lina@studio.ps');
    const omar = await person(h);
    const res = await accept(h, omar, tokenFor(h, 'lina@studio.ps'));
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'INVITE_EMAIL_MISMATCH', details: { maskedEmail: 'l***@studio.ps' } });
    expect((await profileIn(h, omar, profileId))).toBeUndefined();
  });

  it('a used, cancelled, declined or expired link answers 404 with its own reason (AC6)', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const lina = await coOwner(h, owner, profileId);
    const used = await accept(h, await person(h), tokenFor(h, lina.email));
    expect((await read(used)).error.details).toEqual({ reason: 'INVITE_USED' });

    const omar = await person(h);
    const invited = await read(await inviteOwner(h, owner, profileId, omar.email));
    expect(await read(await endInvite(h, owner, profileId, invited.id))).toEqual({ result: 'cancelled' });
    const cancelled = await accept(h, omar, tokenFor(h, omar.email));
    expect(cancelled.status).toBe(404);
    expect((await read(cancelled)).error.details).toEqual({ reason: 'INVITE_CANCELLED' });
    expect((await read(await check(h, tokenFor(h, omar.email)))).error.details).toEqual({ reason: 'INVITE_CANCELLED' });

    const sami = await person(h);
    await inviteOwner(h, owner, profileId, sami.email);
    expect((await decline(h, tokenFor(h, sami.email))).status).toBe(204);
    expect((await read(await accept(h, sami, tokenFor(h, sami.email)))).error.details).toEqual({ reason: 'INVITE_DECLINED' });

    const rami = await person(h);
    await inviteOwner(h, owner, profileId, rami.email);
    h.setNow(new Date(h.now().getTime() + 15 * DAY));
    expect((await read(await accept(h, rami, tokenFor(h, rami.email)))).error.details).toEqual({ reason: 'INVITE_EXPIRED' });
    // The frozen test clock gives both rows one invitedAt, so their order is the id's: compare without it.
    const listed = (await profileIn(h, owner, profileId)).ownerInvites as Loose[];
    expect(listed).toHaveLength(2);
    expect(listed).toEqual(expect.arrayContaining([
      expect.objectContaining({ email: sami.email, state: 'declined' }),
      expect.objectContaining({ email: rami.email, state: 'ended' }),
    ]));
  });

  it('ends the person’s accountant access to the profile (AC5)', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const hadi = await person(h, { displayName: 'Hadi' });
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants`, json({ email: hadi.email }, owner.auth))).status).toBe(201);
    const accMail = h.transport.list({ to: hadi.email }).filter((m) => m.template === 'accountant-invite').at(-1)!;
    const accToken = /\/accountant-invite#([A-Za-z0-9_-]{43})/.exec(accMail.text)![1]!;
    expect((await h.app.request('/v1/accountant-invites/accept', json({ token: accToken }, hadi.auth))).status).toBe(200);
    await coOwner(h, owner, profileId, hadi);
    expect(await h.store.accountantGrants.findActive(hadi.userId, profileId)).toBeNull();
    expect((await profileIn(h, hadi, profileId)).owned).toBe(true);
  });
});

describe('the Owners section data (AC7)', () => {
  it('lists the invites to every owner; only the main owner cancels or dismisses', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const lina = await coOwner(h, owner, profileId);
    const pending = await read(await inviteOwner(h, owner, profileId, 'omar@studio.ps'));
    expect((await profileIn(h, lina, profileId)).ownerInvites).toEqual([expect.objectContaining({ id: pending.id, state: 'pending' })]);
    const refused = await endInvite(h, lina, profileId, pending.id);
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.details).toEqual({ reason: 'NOT_CREATOR' });
    expect(await read(await endInvite(h, owner, profileId, pending.id))).toEqual({ result: 'cancelled' });
    expect((await profileIn(h, owner, profileId)).ownerInvites).toEqual([]);
    expect((await endInvite(h, owner, profileId, pending.id)).status).toBe(404);
  });

  it('a declined invite frees its seat and stays listed until dismissed', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const a = await read(await inviteOwner(h, owner, profileId, 'a@studio.ps'));
    await inviteOwner(h, owner, profileId, 'b@studio.ps');
    expect((await decline(h, tokenFor(h, 'a@studio.ps'))).status).toBe(204);
    expect((await inviteOwner(h, owner, profileId, 'c@studio.ps')).status).toBe(201);
    expect(await read(await endInvite(h, owner, profileId, a.id))).toEqual({ result: 'dismissed' });
    expect((await profileIn(h, owner, profileId)).ownerInvites.map((i: Loose) => i.email).sort()).toEqual(['b@studio.ps', 'c@studio.ps']);
  });
});

describe('POST /v1/owner-invites/decline', () => {
  it('declines signed out, once', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    await inviteOwner(h, owner, profileId, 'lina@studio.ps');
    const token = tokenFor(h, 'lina@studio.ps');
    expect((await decline(h, token)).status).toBe(204);
    const again = await decline(h, token);
    expect(again.status).toBe(404);
    expect((await read(again)).error.details).toEqual({ reason: 'INVITE_DECLINED' });
  });
});

describe('POST /v1/owner-invites/signup', () => {
  it('MUT-1721: with Starter on the new account still starts the 30-day Business trial, and trial_started says so', async () => {
    const started: TrialStartedEvent[] = [];
    const trialEvents: TrialEvents = { trialStarted: (event) => void started.push(event) };
    const h = accountantHarness({ ownerInvites: true, store: new MemoryLedgerStore({ starterPlan: true }), trialEvents });
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    await inviteOwner(h, owner, profileId, 'trial.partner@studio.ps');
    expect((await signup(h, tokenFor(h, 'trial.partner@studio.ps'))).status).toBe(201);
    const user = (await h.store.users.findByEmail('trial.partner@studio.ps'))!;
    const facts = await h.store.billing.factsFor({ ownerUserIds: [user.id], organizationIds: [] });
    expect(facts.trialStarts.get(user.id)).toEqual(h.now());
    expect(started).toEqual([{ plan: 'business', days: TRIAL_DAYS }]);
  });

  it('creates an ACTIVE account on the invited address, already an owner; the main owner gets the note', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    await inviteOwner(h, owner, profileId, 'new.partner@studio.ps', { locale: 'he' });
    const token = tokenFor(h, 'new.partner@studio.ps');
    const res = await signup(h, token);
    expect(res.status).toBe(201);
    expect(await read(res)).toEqual({ email: 'new.partner@studio.ps', status: 'ACTIVE', profileId, profileName: 'Sader Studio' });
    const signedIn = await h.app.request('/v1/device-sessions', json({ email: 'new.partner@studio.ps', password: 'a-long-enough-password' }));
    expect(signedIn.status).toBe(201);
    const me = await read(signedIn);
    const profiles: Loose[] = me.me?.profiles ?? me.profiles;
    expect(profiles.find((p) => p.id === profileId)).toMatchObject({ owned: true });
    expect(mailsTo(h, owner.email, 'owner-invite-accepted')).toEqual([expect.objectContaining({ locale: 'he' })]);
    // The link is used now.
    expect((await read(await signup(h, token))).error.details).toEqual({ reason: 'INVITE_USED' });
  });

  it('refuses an address that already has an account (sign in and accept instead), and stale terms', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    const lina = await person(h);
    await inviteOwner(h, owner, profileId, lina.email);
    const exists = await signup(h, tokenFor(h, lina.email));
    expect(exists.status).toBe(409);
    expect((await read(exists)).error.details).toMatchObject({ reason: 'ACCOUNT_EXISTS' });
    await inviteOwner(h, owner, profileId, 'fresh@studio.ps');
    const stale = await signup(h, tokenFor(h, 'fresh@studio.ps'), { acceptedTermsVersion: '2000-01-01' });
    expect(stale.status).toBe(409);
  });

  it('needs the portal’s own origin', async () => {
    const h = on();
    const { owner, profileId } = await mainOwnerWithBusiness(h);
    await inviteOwner(h, owner, profileId, 'fresh@studio.ps');
    const res = await h.app.request('/v1/owner-invites/signup', json({ token: tokenFor(h, 'fresh@studio.ps'), password: 'a-long-enough-password', acceptedTermsVersion: CURRENT_TERMS.version, turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX' }, { origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('CROSS_SITE_REQUEST');
  });
});
