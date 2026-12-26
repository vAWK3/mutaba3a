import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { firmOwnerPolicy } from '../operator/firm-owner-policy.js';
import type { MalafatRole, MembershipRole } from '../repositories/ports.js';
import { delegatedHarness, lawyer, malafatFirm, type DelegatedHarness, type MalafatFirm } from './helpers/delegated.js';
import { ADMIN, json, person, read } from './helpers/oauth-agent.js';

/**
 * MUT-2651 (ADR-792): every organization, business and firm has one owner. Each way in: operator creation, partner-app
 * provisioning, Malafat's member sync and first sign-in, operator grant and revoke, team changes, leaving, account
 * closing, and what `/v1/me` says.
 */

// The suite's other files make bare firms through the admin route (src/test/bare-firm-fixtures.ts); this one keeps the guard on.
let previous = true;
beforeAll(() => {
  previous = firmOwnerPolicy.required;
  firmOwnerPolicy.required = true;
});
afterAll(() => {
  firmOwnerPolicy.required = previous;
});

const DAY = 24 * 60 * 60 * 1000;
const FIRM = { name: 'Sader Law', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' };

const orgOf = async (h: DelegatedHarness, id: string) => (await h.store.organizations.getById(id))!;
const namedOwner = async (h: DelegatedHarness, id: string) => (await orgOf(h, id)).firmOwnerUserId ?? null;
const ownerAudits = async (h: DelegatedHarness, id: string) =>
  (await h.store.audit.listByOrganization(id, 100)).filter((e) => e.action === 'organization.owner_assigned' || e.action === 'organization.owner_transferred');

/** A firm Malafat feeds, made while the guard is on: its operator names an owner who is not one of its people. */
async function setup() {
  const h = await delegatedHarness({ accountantAccess: true });
  firmOwnerPolicy.required = false;
  const firm = await malafatFirm(h);
  firmOwnerPolicy.required = true;
  return { h, firm };
}

/** Two accounts made a day apart, then seated: `older` has the earlier account whatever order they join in. */
async function accounts(h: DelegatedHarness) {
  const start = h.now();
  const older = await person(h, { flag: false });
  h.setNow(new Date(start.getTime() + 2 * DAY));
  const newer = await person(h, { flag: false });
  return { older, newer };
}

const seat = async (h: DelegatedHarness, firm: MalafatFirm, userId: string, role: MalafatRole) => {
  const subject = `m-${randomUUID()}`;
  firm.seats.push({ subject, email: `${subject}@sader.law`, role });
  await h.store.externalIdentities.syncMembers({ organizationId: firm.organizationId, tenantId: firm.tenant, members: firm.seats, at: h.now(), audit: [] });
  await h.store.externalIdentities.claim({ provider: 'MALAFAT', tenantId: firm.tenant, subject, userId, at: h.now(), audit: [] });
  return subject;
};

const unseat = async (h: DelegatedHarness, firm: MalafatFirm, subject: string) => {
  firm.seats = firm.seats.filter((s) => s.subject !== subject);
  await h.store.externalIdentities.syncMembers({ organizationId: firm.organizationId, tenantId: firm.tenant, members: firm.seats, at: h.now(), audit: [] });
};

/** The fields of a `/v1/me` profile these tests read. */
type MeProfile = { id: string; owned: boolean; keptOnAccountClose?: boolean; owners: { userId: string; creator: boolean }[] };

const me = async (h: DelegatedHarness, cookie: Record<string, string>, profileId: string) => {
  const body = await read(await h.app.request('/v1/me', { headers: cookie }));
  return (body.profiles as MeProfile[]).find((p) => p.id === profileId)!;
};

describe('operator creation', () => {
  it('refuses a firm without an owner, and one whose owner has no account, creating nothing', async () => {
    const { h } = await setup();
    const before = (await h.store.organizations.list()).length;
    const none = await h.app.request('/admin/v1/organizations', json(FIRM, ADMIN));
    expect(none.status).toBe(422);
    expect((await read(none)).error.details).toMatchObject({ reason: 'OWNER_REQUIRED' });
    const unknown = await h.app.request('/admin/v1/organizations', json({ ...FIRM, ownerEmail: 'nobody@sader.law' }, ADMIN));
    expect(unknown.status).toBe(422);
    expect((await read(unknown)).error.details).toMatchObject({ reason: 'OWNER_NOT_FOUND' });
    expect((await h.store.organizations.list()).length).toBe(before);
  });

  it('creates it with the owner as its member, named and audited', async () => {
    const { h } = await setup();
    const boss = await person(h, { flag: false });
    const email = (await h.store.users.getById(boss.userId))!.email;
    const res = await h.app.request('/admin/v1/organizations', json({ ...FIRM, ownerEmail: email.toUpperCase() }, ADMIN));
    expect(res.status).toBe(201);
    const body = await read(res);
    expect(body.firmOwnerUserId).toBe(boss.userId);
    expect((await h.store.memberships.find(boss.userId, body.id))?.role).toBe('OWNER');
    expect((await ownerAudits(h, body.id)).map((e) => e.metadata)).toEqual([{ toUserId: boss.userId, reason: 'had_none' }]);
  });
});

/**
 * THE ONE EXCEPTION to "no owner-less organization", and a temporary one: it ends with MUT-2554. Today
 * `POST /partner/v1/{provider}/profiles` is called by a partner app (Mthool) with no person, so refusing it would break a
 * live contract; the first person to join becomes the owner. MUT-2554 has the person make their account and business
 * during setup, and must remove this exception and this test.
 */
describe('the temporary exception (until MUT-2554): a business a partner app creates before its person signs in', () => {
  it('is accepted with no owner, then the first person to join owns it', async () => {
    const h = await delegatedHarness({ app: { partnerServiceTokens: { MTHOOL: 'mthool-service-token-with-32-characters!' } } });
    const res = await h.app.request('/partner/v1/MTHOOL/profiles', json({ externalTenantId: 't-1', displayName: 'Atelier' }, { 'x-service-token': 'mthool-service-token-with-32-characters!' }));
    expect(res.status).toBe(201);
    const { profileId } = await read(res);
    expect(await namedOwner(h, profileId)).toBeNull();
    const p = await person(h, { flag: false });
    await h.store.memberships.grant(p.userId, profileId, h.now());
    expect(await namedOwner(h, profileId)).toBe(p.userId);
  });
});

describe('Malafat member sync', () => {
  it('names the first to sign in, and keeps a named partner when an older account joins', async () => {
    const { h, firm } = await setup();
    const { older, newer } = await accounts(h);
    await seat(h, firm, newer.userId, 'PARTNER');
    await seat(h, firm, older.userId, 'PARTNER');
    expect(await namedOwner(h, firm.organizationId)).toBe(newer.userId);
  });

  it('moves from a non-partner to the first partner who joins', async () => {
    const { h, firm } = await setup();
    const { older, newer } = await accounts(h);
    await seat(h, firm, older.userId, 'BOOKKEEPER');
    expect(await namedOwner(h, firm.organizationId)).toBe(older.userId);
    await seat(h, firm, newer.userId, 'PARTNER');
    expect(await namedOwner(h, firm.organizationId)).toBe(newer.userId);
  });

  it('moves to the earliest-created remaining partner when Malafat removes the owner', async () => {
    const { h, firm } = await setup();
    const { older, newer } = await accounts(h);
    const third = await person(h, { flag: false });
    const subject = await seat(h, firm, newer.userId, 'PARTNER');
    await seat(h, firm, third.userId, 'PARTNER');
    await seat(h, firm, older.userId, 'PARTNER');
    await unseat(h, firm, subject);
    expect(await namedOwner(h, firm.organizationId)).toBe(older.userId);
    expect((await ownerAudits(h, firm.organizationId)).at(-1) ?? null).not.toBeNull();
    expect((await ownerAudits(h, firm.organizationId)).map((e) => (e.metadata as { reason: string }).reason).sort()).toEqual(['had_none', 'owner_left']);
  });

  it('moves when Malafat re-roles the owner away from partner', async () => {
    const { h, firm } = await setup();
    const { older, newer } = await accounts(h);
    const subject = await seat(h, firm, older.userId, 'PARTNER');
    await seat(h, firm, newer.userId, 'PARTNER');
    firm.seats = firm.seats.map((s) => (s.subject === subject ? { ...s, role: 'ASSOCIATE' as const } : s));
    await h.store.externalIdentities.syncMembers({ organizationId: firm.organizationId, tenantId: firm.tenant, members: firm.seats, at: h.now(), audit: [] });
    expect(await namedOwner(h, firm.organizationId)).toBe(newer.userId);
  });
});

describe('nobody left', () => {
  it('keeps the firm Malafat emptied, without an owner, and names the next to join', async () => {
    const { h, firm } = await setup();
    const { older, newer } = await accounts(h);
    const subject = await seat(h, firm, older.userId, 'PARTNER');
    await unseat(h, firm, subject);
    expect(await namedOwner(h, firm.organizationId)).toBeNull();
    expect((await orgOf(h, firm.organizationId)).firmOwnerAuto).toBe(true);
    await seat(h, firm, newer.userId, 'PARTNER');
    expect(await namedOwner(h, firm.organizationId)).toBe(newer.userId);
  });
});

describe('the operator taking people out', () => {
  it('refuses to empty a firm nobody created, and moves the owner when someone else stays', async () => {
    const { h } = await setup();
    const boss = await person(h, { flag: false });
    const other = await person(h, { flag: false });
    const email = (await h.store.users.getById(boss.userId))!.email;
    const org = await read(await h.app.request('/admin/v1/organizations', json({ ...FIRM, ownerEmail: email }, ADMIN)));
    const only = await h.app.request(`/admin/v1/users/${boss.userId}/memberships/${org.id}`, { method: 'DELETE', headers: ADMIN });
    expect(only.status).toBe(409);
    expect((await read(only)).error.details).toMatchObject({ reason: 'LAST_OWNER' });
    await h.store.memberships.grant(other.userId, org.id, h.now());
    expect((await h.app.request(`/admin/v1/users/${boss.userId}/memberships/${org.id}`, { method: 'DELETE', headers: ADMIN })).status).toBe(200);
    expect(await namedOwner(h, org.id)).toBe(other.userId);
  });
});

describe('every membership write settles the owner (team role, remove, turning a team off)', () => {
  async function firmOfTwo() {
    const { h } = await setup();
    const { older, newer } = await accounts(h);
    const org = await h.store.organizations.create({ ...FIRM, slug: `two-${randomUUID().slice(0, 8)}` });
    await h.store.memberships.grant(older.userId, org.id, h.now());
    await h.store.memberships.grant(newer.userId, org.id, h.now());
    const on = await h.app.request(`/admin/v1/organizations/${org.id}`, json({ firmEnabled: true, ownerUserIds: [older.userId, newer.userId] }, ADMIN, 'PATCH'));
    expect(on.status).toBe(200);
    return { h, id: org.id, older, newer };
  }
  const audit = (organizationId: string) => ({ organizationId, actorType: 'SYSTEM' as const, actorId: null, action: 'membership.role_changed', entityType: 'membership', entityId: organizationId, metadata: {}, requestId: null });

  it('moves on demotion and on removal', async () => {
    const { h, id, older, newer } = await firmOfTwo();
    expect(await namedOwner(h, id)).toBe(older.userId);
    await h.store.memberships.setRole({ organizationId: id, userId: older.userId, role: 'SUBMITTER' as MembershipRole, at: h.now(), audit: audit(id) });
    expect(await namedOwner(h, id)).toBe(newer.userId);
    await h.store.memberships.setRole({ organizationId: id, userId: older.userId, role: 'OWNER', at: h.now(), audit: audit(id) });
    expect(await namedOwner(h, id)).toBe(newer.userId);
    await h.store.memberships.removeMember({ organizationId: id, userId: newer.userId, at: h.now(), audit: audit(id) });
    expect(await namedOwner(h, id)).toBe(older.userId);
  });
});

describe('/v1/me on a Malafat firm', () => {
  async function partners() {
    const { h, firm } = await setup();
    const first = await lawyer(h, firm, 'PARTNER');
    const second = await lawyer(h, firm, 'PARTNER');
    return { h, firm, first, second };
  }

  it('marks the owner as creator for every partner; the others see only the owner', async () => {
    const { h, firm, first, second } = await partners();
    const mine = await me(h, first.cookie, firm.organizationId);
    expect(mine.owners.map((o) => [o.userId, o.creator])).toEqual([[first.userId, true], [second.userId, false]]);
    expect(mine.keptOnAccountClose).toBe(true);
    const theirs = await me(h, second.cookie, firm.organizationId);
    expect(theirs.owners.map((o) => [o.userId, o.creator])).toEqual([[first.userId, true]]);
  });

  it('grants nothing: the owner of a partner-less firm stays what their role makes them', async () => {
    const { h, firm } = await setup();
    const keeper = await lawyer(h, firm, 'BOOKKEEPER');
    expect(await namedOwner(h, firm.organizationId)).toBe(keeper.userId);
    expect((await me(h, keeper.cookie, firm.organizationId)).owned).toBe(false);
  });

  it('keeps the firm when the owner’s account is deleted, and names the next partner', async () => {
    const { h, firm, first, second } = await partners();
    h.setNow(new Date(h.now().getTime() + DAY));
    expect((await h.app.request('/v1/me/closure', json({ password: first.password }, first.cookie))).status).toBe(200);
    h.setNow(new Date(h.now().getTime() + 31 * DAY));
    const purge = await read(await h.app.request('/admin/v1/accounts/purge', json({ dryRun: false }, ADMIN)));
    expect(purge.summary).toMatchObject({ purged: 1, failed: 0 });
    expect(await h.store.organizations.getById(firm.organizationId)).not.toBeNull();
    expect(await namedOwner(h, firm.organizationId)).toBe(second.userId);
  });
});
