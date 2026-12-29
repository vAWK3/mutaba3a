import { describe, expect, it } from 'vitest';
import { FIRM_INVITATION_TTL_MS } from '../firm.js';
import { CURRENT_TERMS } from '../legal.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { ADMIN, DAY, T0, accountantHarness, businessOf, idem, json, person, read, signedIn, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-306 (firm-books D3, D10; ADR-099 amendment "invites"): a firm owner invites staff by email with a role, changes
 * roles and removes members; the invitee checks the link, creates an account (a new address only), signs in and
 * accepts or declines. Every role, the seat limit, single use, the email binding and no enumeration, through the app.
 */
const PASSWORD = 'correct horse battery staple';

async function firmHarness(overrides: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness(overrides);
  const rana = await person(h, { displayName: 'Rana Saleh' });
  const firmId = await businessOf(h, rana, 'Saleh & Co');
  expect((await h.app.request(`/admin/v1/organizations/${firmId}`, json({ firmEnabled: true }, ADMIN, 'PATCH'))).status).toBe(200);
  return { h, rana, firmId };
}

/** The owner on the Firm plan (owner + 5 staff). */
async function onFirmPlan(h: AccountantHarness, owner: Person) {
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier: 'FIRM', reason: 'MUT-306 test' }, ADMIN))).status).toBe(201);
}

const invite = (h: AccountantHarness, by: Person, firmId: string, email: string, role = 'BOOKKEEPER') =>
  h.app.request('/v1/members/invitations', json({ email, role }, { ...by.on(firmId), ...idem() }));

function tokenFor(h: AccountantHarness, email: string): string {
  const mail = h.transport.list({ to: email }).filter((m) => m.template === 'firm-invite').at(-1);
  if (!mail) throw new Error(`no invite mailed to ${email}`);
  const match = /\/firm-invite#([A-Za-z0-9_-]{43})/.exec(mail.text);
  if (!match) throw new Error('no invite link in the mail');
  return match[1]!;
}

const check = (h: AccountantHarness, token: string) => h.app.request('/v1/invitations/check', json({ token }));
const redeem = (h: AccountantHarness, token: string, extra: Record<string, unknown> = {}) =>
  h.app.request('/v1/invitations/redeem', json({ token, password: PASSWORD, acceptedTermsVersion: CURRENT_TERMS.version, ...extra }));
const decide = (h: AccountantHarness, p: Person, invitationId: string, decision: 'accept' | 'decline') => h.app.request(`/v1/invitations/${invitationId}/${decision}`, json({}, p.auth));
const members = async (h: AccountantHarness, p: Person, firmId: string) => read(await h.app.request('/v1/members', { headers: p.on(firmId) }));
const auditOf = async (h: AccountantHarness, firmId: string, prefix: string) => (await h.store.audit.listByOrganization(firmId, 200)).filter((e) => e.action.startsWith(prefix));
const errorOf = async (res: Response) => (await read(res)).error as { code: string; details: Loose };

/** A person invited and joined through the whole flow, as an existing account. */
async function joined(h: AccountantHarness, owner: Person, firmId: string, role: string, name: string): Promise<Person> {
  const p = await person(h, { displayName: name });
  expect((await invite(h, owner, firmId, p.email, role)).status).toBe(202);
  const { invitationId } = await read(await check(h, tokenFor(h, p.email)));
  expect((await decide(h, p, invitationId, 'accept')).status).toBe(200);
  return p;
}

describe('the owner invites (AC1, D3, D10)', () => {
  it('answers 202 with identical bodies for a known and an unknown address, and mails the link only to the invitee', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    const known = await person(h, { displayName: 'Lina Odeh' });
    const before = h.transport.list({}).length;

    const a = await invite(h, rana, firmId, known.email);
    const b = await invite(h, rana, firmId, 'stranger@nowhere.ps');
    expect(a.status).toBe(202);
    expect(b.status).toBe(202);
    const [bodyA, bodyB] = [await read(a), await read(b)];
    expect(bodyA).toEqual(bodyB);
    expect(bodyA).toEqual({ status: 'sent', expiresAt: new Date(T0.getTime() + FIRM_INVITATION_TTL_MS).toISOString() });
    expect(JSON.stringify(bodyA)).not.toMatch(/firm-invite|token/);

    const sent = h.transport.list({}).slice(before);
    expect(sent.map((m) => m.to).sort()).toEqual([known.email, 'stranger@nowhere.ps'].sort());
    expect(sent.every((m) => m.template === 'firm-invite' && m.to !== rana.email)).toBe(true);
    expect(tokenFor(h, known.email)).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sent[0]!.text).toContain('Saleh & Co');
    expect((await auditOf(h, firmId, 'invitation.sent')).map((e) => e.actorId)).toEqual([rana.userId, rana.userId]);
  });

  it('answers a member’s own address the same 202, and mails nothing', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    const before = h.transport.list({}).length;
    const res = await invite(h, rana, firmId, rana.email);
    expect(res.status).toBe(202);
    expect(await read(res)).toEqual({ status: 'sent', expiresAt: new Date(T0.getTime() + FIRM_INVITATION_TTL_MS).toISOString() });
    expect(h.transport.list({}).length).toBe(before);
  });

  it('lets only the firm’s OWNER manage members: a BOOKKEEPER and a SUBMITTER get 403 ROLE_NOT_PERMITTED', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    const lina = await joined(h, rana, firmId, 'BOOKKEEPER', 'Lina Odeh');
    const omar = await joined(h, rana, firmId, 'SUBMITTER', 'Omar Haddad');
    for (const [p, role] of [[lina, 'BOOKKEEPER'], [omar, 'SUBMITTER']] as const) {
      const attempts = [
        invite(h, p, firmId, 'x@studio.ps'),
        h.app.request(`/v1/members/${rana.userId}`, json({ role: 'SUBMITTER' }, p.on(firmId), 'PATCH')),
        h.app.request(`/v1/members/${rana.userId}`, { method: 'DELETE', headers: p.on(firmId) }),
        h.app.request(`/v1/members/invitations/00000000-0000-4000-8000-000000000000/revoke`, json({}, p.on(firmId))),
        h.app.request(`/v1/members/invitations/00000000-0000-4000-8000-000000000000/resend`, json({}, p.on(firmId))),
      ];
      for (const res of await Promise.all(attempts)) {
        expect(res.status).toBe(403);
        expect(await errorOf(res)).toMatchObject({ code: 'ROLE_NOT_PERMITTED', details: { domain: 'members', role } });
      }
    }
    // The bookkeeper reads the members (no invitations); the submitter doesn't (MUT-305).
    const seen = await members(h, lina, firmId);
    expect(seen.items.every((i: Loose) => i.kind === 'member')).toBe(true);
    expect((await h.app.request('/v1/members', { headers: omar.on(firmId) })).status).toBe(403);
  });

  it('refuses a Business profile whose owner lacks team access (403 TEAM_ACCESS_REQUIRED, MUT-959) and a Malafat-synced firm (MANAGED_IN_MALAFAT)', async () => {
    const h = accountantHarness();
    const rana = await person(h);
    const plain = await businessOf(h, rana, 'Plain Studio');
    const res = await invite(h, rana, plain, 'x@studio.ps');
    expect(res.status).toBe(403);
    expect(await errorOf(res)).toMatchObject({ code: 'TEAM_ACCESS_REQUIRED', details: { reason: 'TEAM_ACCESS_REQUIRED' } });

    const { h: h2, rana: owner, firmId } = await firmHarness();
    await h2.store.externalIdentities.syncMembers({ organizationId: firmId, tenantId: 'tenant-1', members: [], at: T0, audit: [] });
    for (const r of [
      await invite(h2, owner, firmId, 'x@studio.ps'),
      await h2.app.request(`/v1/members/${owner.userId}`, json({ role: 'OWNER' }, owner.on(firmId), 'PATCH')),
      await h2.app.request(`/v1/members/${owner.userId}`, { method: 'DELETE', headers: owner.on(firmId) }),
    ]) {
      expect(r.status).toBe(409);
      expect(await errorOf(r)).toMatchObject({ code: 'CONFLICT', details: { reason: 'MANAGED_IN_MALAFAT' } });
    }
  });

  it('requires an Idempotency-Key and replays the same answer', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    expect((await h.app.request('/v1/members/invitations', json({ email: 'a@studio.ps', role: 'BOOKKEEPER' }, rana.on(firmId)))).status).toBe(422);
    const key = idem();
    const first = await h.app.request('/v1/members/invitations', json({ email: 'a@studio.ps', role: 'BOOKKEEPER' }, { ...rana.on(firmId), ...key }));
    const again = await h.app.request('/v1/members/invitations', json({ email: 'a@studio.ps', role: 'BOOKKEEPER' }, { ...rana.on(firmId), ...key }));
    expect(again.status).toBe(202);
    expect(await read(again)).toEqual(await read(first));
    expect(h.transport.list({ to: 'a@studio.ps' })).toHaveLength(1);
  });
});

describe('the seat limit (AC4: owner + 5 staff)', () => {
  it('refuses the 6th staff seat (members and pending invitations) with 409 PLAN_LIMIT members; owners never count', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    await joined(h, rana, firmId, 'BOOKKEEPER', 'Lina');
    await joined(h, rana, firmId, 'SUBMITTER', 'Omar');
    await joined(h, rana, firmId, 'OWNER', 'Sami');
    for (const n of [1, 2, 3]) expect((await invite(h, rana, firmId, `staff${n}@studio.ps`)).status).toBe(202);
    const sixth = await invite(h, rana, firmId, 'staff4@studio.ps', 'SUBMITTER');
    expect(sixth.status).toBe(409);
    expect(await errorOf(sixth)).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'members', plan: 'firm', used: 5, cap: 5, nextPlan: null } });
    // An OWNER invitation takes no seat.
    expect((await invite(h, rana, firmId, 'partner@studio.ps', 'OWNER')).status).toBe(202);
    // Revoking an invitation frees its seat.
    const pending = (await members(h, rana, firmId)).items.find((i: Loose) => i.name === 'staff1@studio.ps');
    expect((await h.app.request(`/v1/members/invitations/${pending.invitationId}/revoke`, json({}, rana.on(firmId)))).status).toBe(204);
    expect((await invite(h, rana, firmId, 'staff4@studio.ps', 'SUBMITTER')).status).toBe(202);
  });

  it('gives a firm whose owner is on the Business plan 2 staff seats (MUT-959, B4)', async () => {
    const { h, rana, firmId } = await firmHarness();
    expect((await h.app.request('/admin/v1/billing/grants', json({ userId: rana.userId, tier: 'BUSINESS', reason: 'x' }, ADMIN))).status).toBe(201);
    for (const n of [1, 2]) expect((await invite(h, rana, firmId, `s${n}@studio.ps`)).status).toBe(202);
    const res = await invite(h, rana, firmId, 'a@studio.ps');
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'members', plan: 'business', cap: 2, nextPlan: null } });
    expect((await invite(h, rana, firmId, 'partner@studio.ps', 'OWNER')).status).toBe(202);
  });

  it('never lets two concurrent invitations pass the limit', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    for (const n of [1, 2, 3, 4]) expect((await invite(h, rana, firmId, `s${n}@studio.ps`)).status).toBe(202);
    const raced = await Promise.all([invite(h, rana, firmId, 'r1@studio.ps'), invite(h, rana, firmId, 'r2@studio.ps')]);
    expect(raced.map((r) => r.status).sort()).toEqual([202, 409]);
  });
});

describe('the invitee (AC2, AC3)', () => {
  it('a new address: check says new, redeem creates the account (never signed in), sign in, accept: a member with the role', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    await invite(h, rana, firmId, 'new.person@studio.ps', 'SUBMITTER');
    const token = tokenFor(h, 'new.person@studio.ps');
    const checked = await read(await check(h, token));
    expect(checked).toMatchObject({ firmName: 'Saleh & Co', inviterName: 'Rana Saleh', role: 'SUBMITTER', maskedEmail: 'n***@studio.ps', account: 'new', termsVersion: CURRENT_TERMS.version });

    const created = await redeem(h, token);
    expect(created.status).toBe(201);
    expect(await read(created)).toEqual({ email: 'new.person@studio.ps', status: 'ACTIVE', invitationId: checked.invitationId });
    expect(created.headers.get('set-cookie')).toBeNull();
    const user = await h.store.users.findByEmail('new.person@studio.ps');
    expect(user).toMatchObject({ status: 'ACTIVE' });
    expect(user!.emailVerifiedAt).not.toBeNull();
    expect(await h.store.memberships.find(user!.id, firmId)).toBeNull();
    // The link can't make a second account; check now says the account exists.
    expect(await errorOf(await redeem(h, token))).toMatchObject({ code: 'CONFLICT', details: { reason: 'ACCOUNT_EXISTS' } });
    expect((await read(await check(h, token))).account).toBe('existing');

    const me = await signedIn(h, 'new.person@studio.ps', PASSWORD, user!.id, '');
    expect((await read(await h.app.request('/v1/me', { headers: me.auth }))).invitations).toEqual([
      { id: checked.invitationId, firmName: 'Saleh & Co', role: 'SUBMITTER', invitedByName: 'Rana Saleh', expiresAt: checked.expiresAt },
    ]);
    const accepted = await decide(h, me, checked.invitationId, 'accept');
    expect(accepted.status).toBe(200);
    expect(await read(accepted)).toEqual({ profileId: firmId, role: 'SUBMITTER' });
    expect(await h.store.memberships.find(user!.id, firmId)).toMatchObject({ role: 'SUBMITTER' });
    const after = await read(await h.app.request('/v1/me', { headers: me.auth }));
    expect(after.invitations).toEqual([]);
    expect(after.profiles.map((p: Loose) => p.id)).toContain(firmId);
    expect((await auditOf(h, firmId, 'invitation.accepted')).map((e) => e.actorId)).toEqual([user!.id]);
  });

  it('an existing account: redeem is refused (its password is never set or reset) and only that address, signed in, accepts', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    const lina = await person(h, { displayName: 'Lina Odeh' });
    const other = await person(h, { displayName: 'Someone Else' });
    await invite(h, rana, firmId, lina.email);
    const token = tokenFor(h, lina.email);
    const linaBefore = await h.store.users.getById(lina.userId);
    expect((await read(await check(h, token))).account).toBe('existing');

    const res = await redeem(h, token, { password: 'a different password entirely' });
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toMatchObject({ code: 'CONFLICT', details: { reason: 'ACCOUNT_EXISTS' } });
    const linaAfter = await h.store.users.getById(lina.userId);
    expect(linaAfter?.passwordHash).toBe(linaBefore?.passwordHash);
    expect(linaAfter?.passwordChangedAt).toEqual(linaBefore?.passwordChangedAt);
    // Her session still works: nothing revoked it.
    expect((await h.app.request('/v1/me', { headers: lina.auth })).status).toBe(200);

    const { invitationId } = await read(await check(h, token));
    const wrong = await decide(h, other, invitationId, 'accept');
    expect(wrong.status).toBe(403);
    expect(await errorOf(wrong)).toMatchObject({ code: 'INVITE_EMAIL_MISMATCH' });
    expect(await h.store.memberships.find(other.userId, firmId)).toBeNull();
    expect((await decide(h, lina, invitationId, 'accept')).status).toBe(200);
  });

  it('answers a used, revoked, expired or unknown link 410 SETUP_LINK_UNUSABLE with details.state', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    const lina = await person(h);
    const stateOf = async (res: Response) => {
      expect(res.status).toBe(410);
      const error = await errorOf(res);
      expect(error.code).toBe('SETUP_LINK_UNUSABLE');
      return error.details.state as string;
    };

    // used: accepted (then declining or accepting again is refused too)
    await invite(h, rana, firmId, lina.email);
    const used = tokenFor(h, lina.email);
    const { invitationId } = await read(await check(h, used));
    expect((await decide(h, lina, invitationId, 'accept')).status).toBe(200);
    expect(await stateOf(await check(h, used))).toBe('used');
    expect(await stateOf(await decide(h, lina, invitationId, 'decline'))).toBe('used');

    // revoked
    await invite(h, rana, firmId, 'gone@studio.ps');
    const revokedToken = tokenFor(h, 'gone@studio.ps');
    const revokedId = (await read(await check(h, revokedToken))).invitationId;
    expect((await h.app.request(`/v1/members/invitations/${revokedId}/revoke`, json({}, rana.on(firmId)))).status).toBe(204);
    expect(await stateOf(await check(h, revokedToken))).toBe('revoked');
    expect(await stateOf(await redeem(h, revokedToken))).toBe('revoked');

    // declined is used too
    const omar = await person(h);
    await invite(h, rana, firmId, omar.email);
    const declinedToken = tokenFor(h, omar.email);
    const declinedId = (await read(await check(h, declinedToken))).invitationId;
    expect((await decide(h, omar, declinedId, 'decline')).status).toBe(204);
    expect(await h.store.memberships.find(omar.userId, firmId)).toBeNull();
    expect(await stateOf(await check(h, declinedToken))).toBe('used');

    // expired after 7 days
    await invite(h, rana, firmId, 'late@studio.ps');
    const lateToken = tokenFor(h, 'late@studio.ps');
    h.setNow(new Date(T0.getTime() + 7 * DAY + 1));
    expect(await stateOf(await check(h, lateToken))).toBe('expired');
    expect(await stateOf(await redeem(h, lateToken))).toBe('expired');

    // unknown, and a link replaced by a resend
    expect(await stateOf(await check(h, 'A'.repeat(43)))).toBe('invalid');
  });

  it('resend mails a new link, the old one stops working, and 7 more days start', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    await invite(h, rana, firmId, 'again@studio.ps');
    const first = tokenFor(h, 'again@studio.ps');
    const id = (await read(await check(h, first))).invitationId;
    h.setNow(new Date(T0.getTime() + DAY));
    const res = await h.app.request(`/v1/members/invitations/${id}/resend`, json({}, rana.on(firmId)));
    expect(res.status).toBe(202);
    expect(await read(res)).toEqual({ status: 'sent', expiresAt: new Date(T0.getTime() + DAY + FIRM_INVITATION_TTL_MS).toISOString() });
    const second = tokenFor(h, 'again@studio.ps');
    expect(second).not.toBe(first);
    expect((await check(h, first)).status).toBe(410);
    expect((await check(h, second)).status).toBe(200);
    expect(await auditOf(h, firmId, 'invitation.resent')).toHaveLength(1);
  });

  it('lists pending invitations to the firm’s OWNER only, after the members, with their ids and expiry', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    await invite(h, rana, firmId, 'waiting@studio.ps', 'SUBMITTER');
    const list = await members(h, rana, firmId);
    expect(list.items).toEqual([
      expect.objectContaining({ kind: 'member', userId: rana.userId, role: 'OWNER', you: true, invitationId: null }),
      expect.objectContaining({ kind: 'invitation', name: 'waiting@studio.ps', role: 'SUBMITTER', pending: true, userId: null, expired: false, expiresAt: new Date(T0.getTime() + FIRM_INVITATION_TTL_MS).toISOString() }),
    ]);
  });
});

describe('roles and removal (AC5, AC6)', () => {
  it('changes a role (audited member.role_changed), refuses the last OWNER and the creator, and lets an OWNER grant OWNER', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    const lina = await joined(h, rana, firmId, 'BOOKKEEPER', 'Lina');
    const patch = (by: Person, userId: string, role: string) => h.app.request(`/v1/members/${userId}`, json({ role }, by.on(firmId), 'PATCH'));

    const changed = await patch(rana, lina.userId, 'SUBMITTER');
    expect(changed.status).toBe(200);
    expect(await read(changed)).toEqual({ userId: lina.userId, role: 'SUBMITTER' });
    expect(await auditOf(h, firmId, 'member.role_changed')).toEqual([expect.objectContaining({ actorType: 'USER', actorId: rana.userId, entityId: lina.userId, metadata: { from: 'BOOKKEEPER', to: 'SUBMITTER' } })]);

    // Rana created the profile: she stays its OWNER, and as its only OWNER can't be removed either.
    expect(await errorOf(await patch(rana, rana.userId, 'BOOKKEEPER'))).toMatchObject({ code: 'CONFLICT', details: { reason: 'CREATOR' } });
    expect(await errorOf(await h.app.request(`/v1/members/${rana.userId}`, { method: 'DELETE', headers: rana.on(firmId) }))).toMatchObject({ code: 'CONFLICT', details: { reason: 'CREATOR' } });

    // An OWNER grants OWNER; the new OWNER then manages members too.
    expect((await patch(rana, lina.userId, 'OWNER')).status).toBe(200);
    expect((await invite(h, lina, firmId, 'by-lina@studio.ps')).status).toBe(202);
    expect((await patch(rana, '00000000-0000-4000-8000-000000000000', 'SUBMITTER')).status).toBe(404);
  });

  it('refuses to demote or remove the last OWNER of an operator firm (LAST_OWNER)', async () => {
    const h = accountantHarness();
    const firm = await read(await h.app.request('/admin/v1/organizations', json({ name: 'Operator Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    const rana = await person(h);
    await h.store.memberships.grant(rana.userId, firm.id, T0);
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [rana.userId] }, ADMIN, 'PATCH'))).status).toBe(200);
    const demote = await h.app.request(`/v1/members/${rana.userId}`, json({ role: 'BOOKKEEPER' }, rana.on(firm.id), 'PATCH'));
    expect(await errorOf(demote)).toMatchObject({ code: 'CONFLICT', details: { reason: 'LAST_OWNER' } });
    const leave = await h.app.request(`/v1/members/${rana.userId}`, { method: 'DELETE', headers: rana.on(firm.id) });
    expect(await errorOf(leave)).toMatchObject({ code: 'CONFLICT', details: { reason: 'LAST_OWNER' } });
  });

  it('removing a member ends their sessions’ access to the firm and keeps their records attributed to them', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    const lina = await joined(h, rana, firmId, 'BOOKKEEPER', 'Lina');
    const made = await h.app.request('/v1/expenses', json({ amount: '12.00', currency: 'ILS', occurredOn: '2026-11-01', title: 'Taxi' }, { ...lina.on(firmId), ...idem() }));
    expect(made.status).toBe(201);
    const expenseId = (await read(made)).id as string;

    const removed = await h.app.request(`/v1/members/${lina.userId}`, { method: 'DELETE', headers: rana.on(firmId) });
    expect(removed.status).toBe(204);
    const after = await h.app.request('/v1/expenses', { headers: lina.on(firmId) });
    expect(after.status).toBe(404);
    expect((await errorOf(after)).details).toMatchObject({ reason: 'PROFILE_NOT_FOUND' });
    expect((await read(await h.app.request('/v1/me', { headers: lina.auth }))).profiles.map((p: Loose) => p.id)).not.toContain(firmId);
    expect(await h.store.expenses.getById(firmId, expenseId)).toMatchObject({ createdByUserId: lina.userId });
    expect(await auditOf(h, firmId, 'member.removed')).toEqual([expect.objectContaining({ actorId: rana.userId, entityId: lina.userId, metadata: { role: 'BOOKKEEPER' } })]);
  });

  it('a newly invited SUBMITTER can’t take the firm’s records file (MUT-305 R6)', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    const omar = await joined(h, rana, firmId, 'SUBMITTER', 'Omar');
    const res = await h.app.request('/v1/records-export', { headers: omar.on(firmId) });
    expect(res.status).toBe(403);
    expect(await errorOf(res)).toMatchObject({ code: 'ROLE_NOT_PERMITTED', details: { role: 'SUBMITTER' } });
  });
});

describe('rate limits (AC8)', () => {
  it('stops an owner at their hourly budget and a firm at its daily one (429, Retry-After)', async () => {
    const { h, rana, firmId } = await firmHarness({ firmInviteOwnerLimiter: new SlidingWindowRateLimiter(2, 3_600_000) });
    await onFirmPlan(h, rana);
    expect((await invite(h, rana, firmId, 'a@studio.ps')).status).toBe(202);
    expect((await invite(h, rana, firmId, 'b@studio.ps')).status).toBe(202);
    const third = await invite(h, rana, firmId, 'c@studio.ps');
    expect(third.status).toBe(429);
    expect(third.headers.get('retry-after')).not.toBeNull();
    expect(h.transport.list({ to: 'c@studio.ps' })).toHaveLength(0);

    const { h: h2, rana: owner, firmId: firm2 } = await firmHarness({ firmInviteFirmLimiter: new SlidingWindowRateLimiter(1, 86_400_000) });
    await onFirmPlan(h2, owner);
    expect((await invite(h2, owner, firm2, 'a@studio.ps')).status).toBe(202);
    expect((await invite(h2, owner, firm2, 'b@studio.ps')).status).toBe(429);
  });
});

// ---- MUT-959 (ADR-512, unify business and firm 1/5): team access is the owner's `team_access` feature --------------

const grantTeam = (h: AccountantHarness, p: Person) => h.app.request(`/admin/v1/users/${p.userId}/features/team_access`, { method: 'PUT', headers: ADMIN });
const revokeTeam = (h: AccountantHarness, p: Person) => h.app.request(`/admin/v1/users/${p.userId}/features/team_access`, { method: 'DELETE', headers: ADMIN });
const profileOf = async (h: AccountantHarness, p: Person, id: string) => ((await read(await h.app.request('/v1/me', { headers: p.auth }))).profiles as Loose[]).find((x) => x.id === id)!;

async function onBusinessPlan(h: AccountantHarness, owner: Person) {
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier: 'BUSINESS', reason: 'MUT-959 test' }, ADMIN))).status).toBe(201);
}

describe('MUT-959: team access opens a team on a plain Business profile', () => {
  it('lets an owner holding team_access invite with no firm request or operator step; /v1/me says team', async () => {
    const h = accountantHarness();
    const rana = await person(h, { displayName: 'Rana Saleh' });
    const studio = await businessOf(h, rana, 'Saleh Studio');
    expect(await profileOf(h, rana, studio)).toMatchObject({ team: false, firm: false, role: null });
    expect((await grantTeam(h, rana)).status).toBe(200);
    expect(await profileOf(h, rana, studio)).toMatchObject({ team: true, firm: true, role: 'OWNER' });
    await onBusinessPlan(h, rana);
    const lina = await joined(h, rana, studio, 'BOOKKEEPER', 'Lina Odeh');
    expect(await profileOf(h, lina, studio)).toMatchObject({ team: true, role: 'BOOKKEEPER' });
  });

  it('never opens a team on a personal profile, whatever the owner holds (409 PERSONAL_PROFILE)', async () => {
    const h = accountantHarness();
    const rana = await person(h);
    expect((await grantTeam(h, rana)).status).toBe(200);
    const me = await read(await h.app.request('/v1/me', { headers: rana.auth }));
    const personal = (me.profiles as Loose[]).find((p) => p.isPersonalDefault)!;
    expect(personal.team).toBe(false);
    const res = await invite(h, rana, personal.id as string, 'x@studio.ps');
    expect(res.status).toBe(409);
    expect(await errorOf(res)).toMatchObject({ code: 'CONFLICT', details: { reason: 'PERSONAL_PROFILE' } });
  });

  it('holds Business to 2 members: the third is 409 PLAN_LIMIT members, and Firm is closed; owners take no seat', async () => {
    const h = accountantHarness();
    const rana = await person(h);
    const studio = await businessOf(h, rana, 'Saleh Studio');
    await grantTeam(h, rana);
    await onBusinessPlan(h, rana);
    await joined(h, rana, studio, 'BOOKKEEPER', 'Lina Odeh');
    expect((await invite(h, rana, studio, 'omar@studio.ps', 'SUBMITTER')).status).toBe(202);
    const third = await invite(h, rana, studio, 'sami@studio.ps', 'SUBMITTER');
    expect(third.status).toBe(409);
    expect(await errorOf(third)).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'members', nextPlan: null } });
  });

  it('keeps members and their roles when the owner\'s team access is removed, and stops new invites (D6)', async () => {
    const h = accountantHarness();
    const rana = await person(h);
    const studio = await businessOf(h, rana, 'Saleh Studio');
    await grantTeam(h, rana);
    await onBusinessPlan(h, rana);
    const omar = await joined(h, rana, studio, 'SUBMITTER', 'Omar Haddad');
    expect((await revokeTeam(h, rana)).status).toBe(200);

    // The submitter is still a submitter: the members list stays closed to them, as before.
    expect(await profileOf(h, omar, studio)).toMatchObject({ role: 'SUBMITTER' });
    expect((await h.app.request('/v1/members', { headers: omar.on(studio) })).status).toBe(403);
    const again = await invite(h, rana, studio, 'x@studio.ps');
    expect(again.status).toBe(403);
    expect(await errorOf(again)).toMatchObject({ code: 'TEAM_ACCESS_REQUIRED' });
  });

  it('keeps an existing firm\'s team open without the flag until MUT-960 retires it', async () => {
    const { h, rana, firmId } = await firmHarness();
    await onFirmPlan(h, rana);
    expect(await profileOf(h, rana, firmId)).toMatchObject({ team: true, firm: true, role: 'OWNER' });
    expect((await invite(h, rana, firmId, 'x@studio.ps')).status).toBe(202);
  });
});
