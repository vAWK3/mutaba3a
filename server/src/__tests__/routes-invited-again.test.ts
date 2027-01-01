import { describe, expect, it } from 'vitest';
import { reconcileSender } from '../receipt-email/access.js';
import { createTeamAccessGate, type TeamAccessGate } from '../identity/team-access.js';
import { TeamClient } from '../identity/team-client.js';
import {
  ADMIN,
  acceptInvite,
  accountantHarness,
  businessOf,
  idem,
  inviteTokenFor,
  json,
  person,
  read,
  shared,
  type AccountantHarness,
  type Loose,
  type Person,
} from './helpers/accountants.js';

/**
 * MUT-2781 (ADR-835): someone removed from a business and invited again gets the new role only. The inviter who asks
 * (`earlierAccess: ASK`) is told first; a caller that says nothing gets NEW_ONLY and is never stopped.
 */
async function firm(overrides: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness({ ownerInvites: true, ...overrides });
  const owner = await person(h, { displayName: 'Rana Saleh' });
  const firmId = await businessOf(h, owner, 'Saleh & Co');
  expect((await h.app.request(`/admin/v1/organizations/${firmId}`, json({ firmEnabled: true }, ADMIN, 'PATCH'))).status).toBe(200);
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier: 'FIRM', reason: 'MUT-2781 test' }, ADMIN))).status).toBe(201);
  return { h, owner, firmId };
}

const inviteMember = (h: AccountantHarness, by: Person, firmId: string, email: string, role: string, extra: Record<string, unknown> = {}, key = idem()) =>
  h.app.request('/v1/members/invitations', json({ email, role, ...extra }, { ...by.on(firmId), ...key }));
const inviteOwner = (h: AccountantHarness, by: Person, firmId: string, email: string, extra: Record<string, unknown> = {}, key = idem()) =>
  h.app.request(`/v1/profiles/${firmId}/owner-invites`, json({ email, ...extra }, { ...by.auth, ...key }));
const inviteReader = (h: AccountantHarness, by: Person, firmId: string, email: string, extra: Record<string, unknown> = {}) =>
  h.app.request(`/v1/profiles/${firmId}/accountants`, json({ email, ...extra }, by.auth));

function linkToken(h: AccountantHarness, email: string, template: string): string {
  const mail = h.transport.list({ to: email }).filter((m) => m.template === template).at(-1);
  const match = mail && new RegExp(`/${template}#([A-Za-z0-9_-]{43})`).exec(mail.text);
  if (!match) throw new Error(`no ${template} mailed to ${email}`);
  return match[1]!;
}

async function acceptMember(h: AccountantHarness, p: Person) {
  const { invitationId } = await read(await h.app.request('/v1/invitations/check', json({ token: linkToken(h, p.email, 'firm-invite') })));
  expect((await h.app.request(`/v1/invitations/${invitationId}/accept`, json({}, p.auth))).status).toBe(200);
}
async function joinAs(h: AccountantHarness, owner: Person, firmId: string, p: Person, role: string) {
  expect((await inviteMember(h, owner, firmId, p.email, role)).status).toBe(202);
  await acceptMember(h, p);
}
const removeMember = async (h: AccountantHarness, owner: Person, firmId: string, p: Person) =>
  expect((await h.app.request(`/v1/members/${p.userId}`, { method: 'DELETE', headers: owner.on(firmId) })).status).toBe(204);

const roleOf = async (h: AccountantHarness, p: Person, firmId: string) => (await h.store.memberships.find(p.userId, firmId))?.role ?? null;
const mails = (h: AccountantHarness, email: string) => h.transport.list({ to: email }).length;
const auditOf = async (h: AccountantHarness, firmId: string, action: string) => (await h.store.audit.listByOrganization(firmId, 500)).filter((e) => e.action === action);
const details = async (res: Response) => ((await read(res)).error as { code: string; details: Loose }).details;

async function formerBookkeeper(h: AccountantHarness, owner: Person, firmId: string) {
  const omar = await person(h, { displayName: 'Omar Haddad' });
  await joinAs(h, owner, firmId, omar, 'BOOKKEEPER');
  await removeMember(h, owner, firmId, omar);
  return omar;
}

describe('a team member invited again', () => {
  it('is announced when asked: 409 EARLIER_ACCESS with the role and dates, nothing sent', async () => {
    const { h, owner, firmId } = await firm();
    const omar = await formerBookkeeper(h, owner, firmId);
    const sent = mails(h, omar.email);

    const res = await inviteMember(h, owner, firmId, omar.email, 'SUBMITTER', { earlierAccess: 'ASK' });
    expect(res.status).toBe(409);
    const d = await details(res);
    expect(d).toMatchObject({ reason: 'EARLIER_ACCESS', role: 'BOOKKEEPER' });
    expect(Date.parse(d.from)).toBeLessThanOrEqual(Date.parse(d.until));
    expect(mails(h, omar.email)).toBe(sent);
    expect(await h.store.firmInvitations.listPending(firmId)).toEqual([]);
  });

  it('confirmed with the same Idempotency-Key, gets the new role only, and the choice is recorded', async () => {
    const { h, owner, firmId } = await firm();
    const omar = await formerBookkeeper(h, owner, firmId);
    const key = idem();
    expect((await inviteMember(h, owner, firmId, omar.email, 'SUBMITTER', { earlierAccess: 'ASK' }, key)).status).toBe(409);
    expect((await inviteMember(h, owner, firmId, omar.email, 'SUBMITTER', { earlierAccess: 'NEW_ONLY' }, key)).status).toBe(202);
    const record = (await auditOf(h, firmId, 'invitation.sent')).find((e) => e.metadata?.earlierAccess)!;
    expect(record.actorId).toBe(owner.userId);
    expect(record.createdAt).toBeInstanceOf(Date);
    expect(record.metadata).toMatchObject({ role: 'SUBMITTER', earlierAccess: 'NEW_ONLY', earlierRole: 'BOOKKEEPER', kept: [] });
    await acceptMember(h, omar);
    expect(await roleOf(h, omar, firmId)).toBe('SUBMITTER');
  });

  it('with no choice sent (an older app), is sent at once as NEW_ONLY', async () => {
    const { h, owner, firmId } = await firm();
    const omar = await formerBookkeeper(h, owner, firmId);
    expect((await inviteMember(h, owner, firmId, omar.email, 'SUBMITTER')).status).toBe(202);
    expect((await auditOf(h, firmId, 'invitation.sent')).find((e) => e.metadata?.earlierAccess)!.metadata).toMatchObject({ earlierAccess: 'NEW_ONLY', kept: [] });
    expect((await h.store.firmInvitations.listPending(firmId)).map((i) => i.role)).toEqual(['SUBMITTER']);
  });

  it('says nothing for someone never there, with an account or without one', async () => {
    const { h, owner, firmId } = await firm();
    const stranger = await person(h, { displayName: 'Lina Odeh' });
    const a = await inviteMember(h, owner, firmId, stranger.email, 'SUBMITTER', { earlierAccess: 'ASK' });
    const b = await inviteMember(h, owner, firmId, 'nobody@nowhere.ps', 'SUBMITTER', { earlierAccess: 'ASK' });
    expect([a.status, b.status]).toEqual([202, 202]);
    expect(await read(a)).toEqual(await read(b));
    expect((await auditOf(h, firmId, 'invitation.sent')).filter((e) => e.metadata?.earlierAccess)).toEqual([]);
  });

  it('tells nobody who may not invite', async () => {
    const { h, owner, firmId } = await firm();
    const lina = await person(h, { displayName: 'Lina Odeh' });
    const other = await person(h, { displayName: 'Other' });
    await joinAs(h, owner, firmId, lina, 'BOOKKEEPER');
    const omar = await formerBookkeeper(h, owner, firmId);
    for (const res of [
      await inviteMember(h, lina, firmId, omar.email, 'SUBMITTER', { earlierAccess: 'ASK' }),
      await inviteOwner(h, lina, firmId, omar.email, { earlierAccess: 'ASK' }),
      await inviteReader(h, lina, firmId, omar.email, { earlierAccess: 'ASK' }),
      await inviteMember(h, other, firmId, omar.email, 'SUBMITTER', { earlierAccess: 'ASK' }),
    ]) {
      expect([403, 404]).toContain(res.status);
      expect(JSON.stringify(await read(res))).not.toContain('EARLIER_ACCESS');
    }
  });

  it('does not get back an invitation or a receipts address left open at removal', async () => {
    const { h, owner, firmId } = await firm();
    const omar = await person(h, { displayName: 'Omar Haddad' });
    await joinAs(h, owner, firmId, omar, 'BOOKKEEPER');
    await h.store.receiptEmailSenders.add({ userId: omar.userId, organizationId: firmId, email: 'omar@home.ps', emailKey: 'omar@home.ps', tokenDigest: 'd'.repeat(64), tokenExpiresAt: new Date(h.now().getTime() + 1000), at: h.now(), max: 5, verified: true } as never);
    await h.store.receiptEmailSenders.add({ userId: omar.userId, organizationId: await businessOf(h, omar, 'Omar & Co'), email: 'omar@other.ps', emailKey: 'omar@other.ps', tokenDigest: 'a'.repeat(64), tokenExpiresAt: null, at: h.now(), max: 5, verified: true } as never);
    expect(await h.store.receiptEmailSenders.listForUser(omar.userId)).toHaveLength(2);
    // The invite routes send a member nothing, so the open invitation is put in the store directly.
    const pending = (h.store as unknown as { firmInvitationMap: Map<string, Loose> }).firmInvitationMap;
    pending.set('open', { id: 'open', organizationId: firmId, email: omar.email, role: 'OWNER', status: 'PENDING', createdAt: h.now(), expiresAt: new Date(h.now().getTime() + 60_000), tokenDigest: 'f'.repeat(64) });
    await removeMember(h, owner, firmId, omar);
    expect(pending.get('open').status).toBe('REVOKED');
    // The addresses he sent this business's receipts from are deleted; the one for his own business stays.
    expect(await h.store.receiptEmailSenders.listForUser(omar.userId)).toMatchObject([{ email: 'omar@other.ps', status: 'VERIFIED' }]);
  });

  it('removed before addresses were deleted: an address still here stays paused until they choose a profile for it', async () => {
    const { h, owner, firmId } = await firm();
    const omar = await formerBookkeeper(h, owner, firmId);
    await h.store.receiptEmailSenders.add({ userId: omar.userId, organizationId: firmId, email: 'omar@home.ps', emailKey: 'omar@home.ps', tokenDigest: 'd'.repeat(64), tokenExpiresAt: null, at: h.now(), max: 5, verified: true } as never);
    await joinAs(h, owner, firmId, omar, 'BOOKKEEPER');
    const again = async () => reconcileSender(h.store, (await h.store.receiptEmailSenders.listForUser(omar.userId))[0]!, h.now(), { accountantAccess: true });
    expect(await again()).toMatchObject({ email: 'omar@home.ps', status: 'DISABLED', disabledReason: 'REMOVED' });
    await h.store.receiptEmailSenders.setProfile({ id: (await again()).id, organizationId: firmId, at: h.now() });
    expect(await again()).toMatchObject({ status: 'VERIFIED', disabledReason: null });
  });
});

describe('nothing else stays open at a removal', () => {
  it('a member removed loses an open accountant invite and an open co-owner invite', async () => {
    const { h, owner, firmId } = await firm();
    const omar = await person(h, { displayName: 'Omar Haddad' });
    expect((await inviteReader(h, owner, firmId, omar.email)).status).toBe(201);
    const readerToken = inviteTokenFor(h, omar.email);
    expect((await inviteOwner(h, owner, firmId, omar.email)).status).toBe(201);
    const ownerToken = linkToken(h, omar.email, 'owner-invite');
    await h.store.memberships.grant(omar.userId, firmId, h.now());
    await removeMember(h, owner, firmId, omar);
    expect((await acceptInvite(h, omar, readerToken)).status).toBeGreaterThanOrEqual(400);
    expect((await h.app.request('/v1/owner-invites/accept', json({ token: ownerToken }, { ...omar.auth, ...idem() }))).status).toBeGreaterThanOrEqual(400);
    expect(await roleOf(h, omar, firmId)).toBeNull();
    expect(await h.store.accountantGrants.findActive(omar.userId, firmId)).toBeNull();
  });

  it('a lapsed invite never hides that the person was here, nor do their other records', async () => {
    const { h, owner, firmId } = await firm();
    const omar = await formerBookkeeper(h, owner, firmId);
    for (let i = 0; i < 120; i++) await h.store.audit.append({ organizationId: firmId, actorType: 'USER', actorId: omar.userId, action: 'user.signed_in', entityType: 'user', entityId: omar.userId, metadata: {}, requestId: null });
    await h.store.memberships.grant(omar.userId, firmId, h.now());
    await removeMember(h, owner, firmId, omar);
    expect((await inviteReader(h, owner, firmId, omar.email)).status).toBe(201);
    const asked = await inviteMember(h, owner, firmId, omar.email, 'SUBMITTER', { earlierAccess: 'ASK' });
    expect(asked.status).toBe(409);
    expect(await details(asked)).toMatchObject({ reason: 'EARLIER_ACCESS' });
  });
});

describe('a co-owner invited again', () => {
  it('is announced with the OWNER role; with no choice it goes out as NEW_ONLY', async () => {
    const { h, owner, firmId } = await firm();
    const lina = await person(h, { displayName: 'Lina Haddad' });
    expect((await inviteOwner(h, owner, firmId, lina.email)).status).toBe(201);
    const token = linkToken(h, lina.email, 'owner-invite');
    expect((await h.app.request('/v1/owner-invites/accept', json({ token }, { ...lina.auth, ...idem() }))).status).toBe(200);
    expect((await h.app.request(`/v1/profiles/${firmId}/owners/${lina.userId}`, { method: 'DELETE', headers: { ...owner.auth, ...idem() } })).status).toBeLessThan(300);

    const asked = await inviteOwner(h, owner, firmId, lina.email, { earlierAccess: 'ASK' });
    expect(asked.status).toBe(409);
    expect(await details(asked)).toMatchObject({ reason: 'EARLIER_ACCESS', role: 'OWNER', from: expect.any(String), until: expect.any(String) });
    expect((await inviteOwner(h, owner, firmId, lina.email)).status).toBe(201);
    expect((await auditOf(h, firmId, 'owner_invite.invited')).find((e) => e.metadata?.earlierAccess)!.metadata).toMatchObject({ earlierAccess: 'NEW_ONLY', earlierRole: 'OWNER', kept: [] });
  });
});

describe('an accountant invited again', () => {
  const grantsOf = async (h: AccountantHarness, owner: Person, firmId: string) => (await read(await h.app.request(`/v1/profiles/${firmId}/accountants`, { headers: owner.auth }))).items;

  it('is announced with the role and the dates, and nothing about the office’s own notes', async () => {
    const { h, owner, firmId } = await firm();
    const hadi = await shared(h, owner, firmId);
    await h.store.receiptEmailSenders.add({ userId: hadi.userId, organizationId: firmId, email: 'hadi@office.ps', emailKey: 'hadi@office.ps', tokenDigest: 'e'.repeat(64), tokenExpiresAt: null, at: h.now(), max: 5, verified: true } as never);
    const [grant] = await grantsOf(h, owner, firmId);
    expect((await h.app.request(`/v1/profiles/${firmId}/accountants/${grant.id}`, { method: 'DELETE', headers: owner.auth })).status).toBeLessThan(300);

    const asked = await inviteReader(h, owner, firmId, hadi.email, { earlierAccess: 'ASK' });
    expect(asked.status).toBe(409);
    const d = await details(asked);
    expect(Object.keys(d).sort()).toEqual(['from', 'reason', 'role', 'until']);
    expect(d).toMatchObject({ reason: 'EARLIER_ACCESS', role: 'ACCOUNTANT', from: expect.any(String), until: expect.any(String) });

    expect((await inviteReader(h, owner, firmId, hadi.email)).status).toBe(201);
    expect((await auditOf(h, firmId, 'accountant.invited')).find((e) => e.metadata?.earlierAccess)!.metadata).toMatchObject({ earlierAccess: 'NEW_ONLY', earlierRole: 'ACCOUNTANT', kept: [] });
    expect((await acceptInvite(h, hadi, inviteTokenFor(h, hadi.email))).status).toBe(200);
    // An address they sent this business's receipts from stays paused.
    const sender = (await h.store.receiptEmailSenders.listForUser(hadi.userId)).find((s) => s.email === 'hadi@office.ps')!;
    expect(await reconcileSender(h.store, sender, h.now(), { accountantAccess: true })).toMatchObject({ status: 'DISABLED', disabledReason: 'REMOVED' });
  });

  it('is not announced to another business they never read', async () => {
    const { h, owner, firmId } = await firm();
    const hadi = await shared(h, owner, firmId);
    const [grant] = await grantsOf(h, owner, firmId);
    await h.app.request(`/v1/profiles/${firmId}/accountants/${grant.id}`, { method: 'DELETE', headers: owner.auth });
    const other = await person(h, { displayName: 'Other Owner' });
    const theirs = await businessOf(h, other, 'Other & Co');
    expect((await inviteReader(h, other, theirs, hadi.email, { earlierAccess: 'ASK' })).status).toBe(201);
  });

  it('says nothing for one whose invite was only cancelled', async () => {
    const { h, owner, firmId } = await firm();
    expect((await inviteReader(h, owner, firmId, 'new@books.ps')).status).toBe(201);
    const [grant] = await grantsOf(h, owner, firmId);
    await h.app.request(`/v1/profiles/${firmId}/accountants/${grant.id}`, { method: 'DELETE', headers: owner.auth });
    expect((await inviteReader(h, owner, firmId, 'new@books.ps', { earlierAccess: 'ASK' })).status).toBe(201);
  });
});

describe('a business on its Barmajiyat team', () => {
  it('asks first, then ends the membership the team already ended, so the invited role is the one that counts', async () => {
    const removed = new Set<string>();
    const gate: TeamAccessGate = { verdict: async (userId) => (removed.has(userId) ? 'removed' : 'allowed') };
    const { h, owner, firmId } = await firm({ teamAccess: gate });
    const omar = await person(h, { displayName: 'Omar Haddad' });
    await joinAs(h, owner, firmId, omar, 'BOOKKEEPER');
    removed.add(omar.userId);

    const asked = await inviteMember(h, owner, firmId, omar.email, 'SUBMITTER', { earlierAccess: 'ASK' });
    expect(asked.status).toBe(409);
    expect(await details(asked)).toMatchObject({ role: 'BOOKKEEPER', until: null });
    expect(await roleOf(h, omar, firmId)).toBe('BOOKKEEPER');

    expect((await inviteMember(h, owner, firmId, omar.email, 'SUBMITTER')).status).toBe(202);
    expect(await roleOf(h, omar, firmId)).toBeNull();
    removed.delete(omar.userId);
    await acceptMember(h, omar);
    expect(await roleOf(h, omar, firmId)).toBe('SUBMITTER');
  });

  const gateWith = (rejoinedAt: string | null) =>
    createTeamAccessGate({
      teams: { listTeamSourced: async () => ['org-1'] },
      identities: { findByUser: async () => null },
      checker: { check: async () => ({ verdict: 'ACTIVE', stale: false, source: 'TEAM', role: 'MEMBER', rejoinedAt }) },
    });

  it('refuses a membership made before the person joined the team again; a Team without `rejoined` changes nothing', async () => {
    const before = async () => new Date('2026-11-01T00:00:00Z');
    const after = async () => new Date('2026-12-01T00:00:00Z');
    expect(await gateWith('2026-11-15T00:00:00Z').verdict('u', 'org-1', before)).toBe('removed');
    expect(await gateWith('2026-11-15T00:00:00Z').verdict('u', 'org-1', after)).toBe('allowed');
    expect(await gateWith(null).verdict('u', 'org-1', before)).toBe('allowed');
  });

  it('sends NEW_ONLY to the Team service when the caller says nothing', async () => {
    const bodies: unknown[] = [];
    const client = new TeamClient({
      baseUrl: 'https://team.test',
      app: 'mtb3a',
      secret: 's',
      fetch: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response('{}', { status: 201 });
      },
    });
    await client.personChange('org', { kind: 'invite', email: 'a@b.ps', role: 'MEMBER' }, 'token');
    await client.personChange('org', { kind: 'invite', email: 'a@b.ps', role: 'MEMBER', earlierAccess: 'ASK' }, 'token');
    expect(bodies).toEqual([
      { email: 'a@b.ps', role: 'MEMBER', earlierAccess: 'NEW_ONLY' },
      { email: 'a@b.ps', role: 'MEMBER', earlierAccess: 'ASK' },
    ]);
  });
});
