import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { CURRENT_TERMS } from '../legal.js';
import { renderPush } from '../push/messages.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, SAME_ORIGIN, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/** MUT-2528 (ADR-771): whoever invited a co-owner or a firm member hears that they joined. */
/** 11:00 in Jerusalem: not quiet. */
const NOW = new Date('2026-11-29T09:00:00Z');
const PHONE = { 'x-app-platform': 'ios' };

async function setup() {
  const store = new MemoryLedgerStore();
  const sender = new FakePushSender();
  const h = accountantHarness({ store, push: createPushService({ store, sender, logger: pino({ level: 'silent' }) }), ownerInvites: true, businessHome: true });
  h.setNow(NOW);
  const owner = await person(h, { displayName: 'Rana Saleh' });
  const profileId = await businessOf(h, owner, 'Saleh & Co');
  expect((await h.app.request('/v1/push-devices', json({ platform: 'ios', token: 'owner-phone' }, owner.auth))).status).toBeLessThan(300);
  const bell = async (p: Person, extra: Record<string, string> = {}) => (await read(await h.app.request('/v1/me/notifications', { headers: { ...p.auth, ...extra } }))).items as Loose[];
  return { h, store, sender, owner, profileId, bell };
}

const linkToken = (h: AccountantHarness, email: string, template: 'owner-invite' | 'firm-invite') =>
  new RegExp(`/${template}#([A-Za-z0-9_-]{43})`).exec(h.transport.list({ to: email }).filter((m) => m.template === template).at(-1)!.text)![1]!;
const joinedMails = (h: AccountantHarness, email: string) => h.transport.list({ to: email }).filter((m) => m.template === 'owner-invite-accepted');

async function inviteCoOwner(h: AccountantHarness, owner: Person, profileId: string, email: string) {
  expect((await h.app.request(`/v1/profiles/${profileId}/owner-invites`, json({ email }, { ...owner.auth, ...idem() }))).status).toBe(201);
  return linkToken(h, email, 'owner-invite');
}

async function inviteToFirm(h: AccountantHarness, owner: Person, firmId: string, email: string) {
  expect((await h.app.request(`/admin/v1/organizations/${firmId}`, json({ firmEnabled: true }, ADMIN, 'PATCH'))).status).toBe(200);
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier: 'FIRM', reason: 'MUT-2528 test' }, ADMIN))).status).toBe(201);
  expect((await h.app.request('/v1/members/invitations', json({ email, role: 'BOOKKEEPER' }, { ...owner.on(firmId), ...idem() }))).status).toBe(202);
  return (await read(await h.app.request('/v1/invitations/check', json({ token: linkToken(h, email, 'firm-invite') })))).invitationId as string;
}

describe('a co-owner joins (MUT-2528)', () => {
  it('tells the inviter: one mail, one push and one bell row, no person’s name on the last two', async () => {
    const t = await setup();
    const partner = await person(t.h, { displayName: 'Lina Haddad' });
    const token = await inviteCoOwner(t.h, t.owner, t.profileId, partner.email);
    for (let i = 0; i < 2; i += 1) expect((await t.h.app.request('/v1/owner-invites/accept', json({ token }, { ...partner.auth, ...idem() }))).status).toBe(200);
    expect(joinedMails(t.h, t.owner.email)).toHaveLength(1);
    expect(t.sender.deliveries).toHaveLength(1);
    expect(t.sender.deliveries[0]).toMatchObject({ token: 'owner-phone', body: 'Someone joined Saleh & Co', data: { kind: 'member_joined', profileId: t.profileId } });
    expect(JSON.stringify(t.sender.deliveries)).not.toContain('Lina');
    const rows = await t.bell(t.owner);
    expect(rows).toEqual([expect.objectContaining({ reminderKind: 'member_joined', profileId: t.profileId, profileName: 'Saleh & Co', subject: null, read: false, target: { type: 'people', profileId: t.profileId } })]);
    expect(await t.bell(partner)).toEqual([]);
  });

  it('tells the inviter when the invitee signs up from the link', async () => {
    const t = await setup();
    const token = await inviteCoOwner(t.h, t.owner, t.profileId, 'new@studio.ps');
    const res = await t.h.app.request('/v1/owner-invites/signup', json({ token, password: 'a-long-enough-password', displayName: 'New Partner', acceptedTermsVersion: CURRENT_TERMS.version, turnstileToken: 'XXXX.DUMMY.TOKEN.XXXX' }, SAME_ORIGIN));
    expect(res.status).toBe(201);
    expect(t.sender.deliveries).toHaveLength(1);
    expect(await t.bell(t.owner)).toHaveLength(1);
  });

  it('keeps the row from a phone that cannot open it, its dot included, until it says `joined`', async () => {
    const t = await setup();
    const partner = await person(t.h);
    const token = await inviteCoOwner(t.h, t.owner, t.profileId, partner.email);
    await t.h.app.request('/v1/owner-invites/accept', json({ token }, { ...partner.auth, ...idem() }));
    const dot = async (extra: Record<string, string>) => (await read(await t.h.app.request('/v1/me', { headers: { ...t.owner.auth, ...extra } }))).notificationsUnread;
    expect(await t.bell(t.owner, PHONE)).toEqual([]);
    expect(await t.bell(t.owner, { ...PHONE, 'x-mutaba3a-notices': 'approvals' })).toEqual([]);
    expect(await dot(PHONE)).toBe(false);
    const knows = { ...PHONE, 'x-mutaba3a-notices': 'approvals, joined' };
    expect(await t.bell(t.owner, knows)).toHaveLength(1);
    expect(await dot(knows)).toBe(true);
  });

  it('says nothing for a declined invite', async () => {
    const t = await setup();
    const token = await inviteCoOwner(t.h, t.owner, t.profileId, 'no@studio.ps');
    expect((await t.h.app.request('/v1/owner-invites/decline', json({ token }))).status).toBe(204);
    expect(t.sender.deliveries).toEqual([]);
    expect(await t.bell(t.owner)).toEqual([]);
  });
});

describe('a firm member joins (MUT-2528)', () => {
  it('mails, pushes and lists it for the inviter, once', async () => {
    const t = await setup();
    const member = await person(t.h, { displayName: 'Omar Haddad' });
    const invitationId = await inviteToFirm(t.h, t.owner, t.profileId, member.email);
    const accept = () => t.h.app.request(`/v1/invitations/${invitationId}/accept`, json({}, member.auth));
    expect((await accept()).status).toBe(200);
    expect((await accept()).status).toBe(410);
    expect(joinedMails(t.h, t.owner.email).map((m) => m.subject)).toEqual(['Omar Haddad joined Saleh & Co']);
    expect(t.sender.deliveries.map((d) => d.body)).toEqual(['Someone joined Saleh & Co']);
    expect(await t.bell(t.owner)).toHaveLength(1);
  });

  it('says nothing for a declined invitation', async () => {
    const t = await setup();
    const member = await person(t.h);
    const invitationId = await inviteToFirm(t.h, t.owner, t.profileId, member.email);
    expect((await t.h.app.request(`/v1/invitations/${invitationId}/decline`, json({}, member.auth))).status).toBe(204);
    expect(joinedMails(t.h, t.owner.email)).toEqual([]);
    expect(t.sender.deliveries).toEqual([]);
  });
});

describe('the words', () => {
  it('names the business only, in the three languages', () => {
    const names = { profile: 'Saleh & Co' };
    expect(renderPush('member_joined', {}, 'ar', names).body).toBe('انضم أحدهم إلى «\u2068Saleh & Co\u2069»');
    expect(renderPush('member_joined', {}, 'he', names).body).toBe('מישהו הצטרף אל \u2068Saleh & Co\u2069');
    expect(renderPush('member_joined', {}, 'en').body).toBe('Someone joined your business');
  });
});
