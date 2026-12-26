import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { MalafatRole } from '../repositories/ports.js';
import { delegatedHarness, malafatFirm } from './helpers/delegated.js';
import { accountantHarness, ADMIN, businessOf, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { person as malafatPerson } from './helpers/oauth-agent.js';

/**
 * MUT-2617: GET /v1/business-summary, what each Business page card says. The access rules are the point: a reader gets no
 * state for a card they may not open (owner, co-owner, bookkeeper, submitter, accountant, a Malafat firm's partner).
 */

const harness = () => accountantHarness({ store: new MemoryLedgerStore(), ownerInvites: true, payroll: { jobToken: 'x' } as never, businessPapers: true, savedItems: true });

const summary = (h: AccountantHarness, p: Person, profileId: string) => h.app.request('/v1/business-summary', { headers: p.on(profileId) });
const states = async (h: AccountantHarness, p: Person, profileId: string): Promise<Loose> => {
  const res = await summary(h, p, profileId);
  expect(res.status).toBe(200);
  return read(res);
};
const OWNER_PARTS = ['accountant', 'details', 'papers', 'accounts', 'categories'] as const;
const NONE = { team: null, accountant: null, employees: null, details: null, papers: null, accounts: null, categories: null, priceList: null };

async function ownedBusiness(h: AccountantHarness) {
  const owner = await person(h, { displayName: 'Hala Sader' });
  const profileId = await businessOf(h, owner, 'Ruwaa');
  return { owner, profileId };
}

async function firm(h: AccountantHarness) {
  const { owner, profileId } = await ownedBusiness(h);
  expect((await h.app.request(`/admin/v1/organizations/${profileId}`, json({ firmEnabled: true }, ADMIN, 'PATCH'))).status).toBe(200);
  const join = async (name: string, role: 'BOOKKEEPER' | 'SUBMITTER') => {
    const p = await person(h, { displayName: name });
    await h.store.memberships.grant(p.userId, profileId, h.now());
    expect((await h.app.request(`/admin/v1/organizations/${profileId}/members/${p.userId}/role`, json({ role }, ADMIN, 'PUT'))).status).toBe(200);
    return p;
  };
  return { owner, profileId, bookkeeper: await join('Adam Keeps', 'BOOKKEEPER'), submitter: await join('Lina Sends', 'SUBMITTER') };
}

describe('GET /v1/business-summary: who reads what', () => {
  it('the owner of a new business: only you, nothing there yet, counts as the pages would show them', async () => {
    const h = harness();
    const { owner, profileId } = await ownedBusiness(h);
    const got = await states(h, owner, profileId);
    expect(got.team).toEqual({ people: 1, invited: 0, names: ['Hala Sader'] });
    expect(got.accountant).toEqual({ names: [], invited: 0 });
    expect(got.details).toEqual({ taxNumber: null });
    expect(got.accounts).toEqual({ banks: 0, cards: 0 });
    for (const part of OWNER_PARTS) expect(got[part]).not.toBeNull();
  });

  it('a co-owner reads what the owner reads, and a pending co-owner invitation counts as invited', async () => {
    const h = harness();
    const { owner, profileId } = await ownedBusiness(h);
    const partner = await person(h, { displayName: 'Nur Partner' });
    expect((await h.app.request(`/v1/profiles/${profileId}/owner-invites`, json({ email: partner.email }, { ...owner.auth, ...idem() }))).status).toBe(201);
    expect((await states(h, owner, profileId)).team).toMatchObject({ people: 1, invited: 1 });
    const token = /\/owner-invite#([A-Za-z0-9_-]{43})/.exec(h.transport.list({ to: partner.email }).at(-1)!.text)![1]!;
    expect((await h.app.request('/v1/owner-invites/accept', json({ token }, { ...partner.auth, ...idem() }))).status).toBe(200);
    const got = await states(h, partner, profileId);
    expect(got.team).toEqual({ people: 2, invited: 0, names: ['Nur Partner', 'Hala Sader'] });
    for (const part of OWNER_PARTS) expect(got[part]).not.toBeNull();
  });

  it('a bookkeeper reads the team and the price list, and no state for an owner’s card', async () => {
    const h = harness();
    const { profileId, bookkeeper } = await firm(h);
    const got = await states(h, bookkeeper, profileId);
    expect(got.team).toMatchObject({ people: 3 });
    expect(got.priceList).toEqual({ items: 0 });
    for (const part of [...OWNER_PARTS, 'employees'] as const) expect(got[part]).toBeNull();
  });

  it('a submitter reads nothing', async () => {
    const h = harness();
    const { profileId, submitter } = await firm(h);
    expect(await states(h, submitter, profileId)).toEqual(NONE);
  });

  it('an accountant is refused: no state at all', async () => {
    const h = harness();
    const { owner, profileId } = await ownedBusiness(h);
    const accountant = await shared(h, owner, profileId);
    expect((await summary(h, accountant, profileId)).status).toBe(403);
    expect((await states(h, owner, profileId)).accountant.names).toHaveLength(1);
  });

  it('a Personal profile has no states', async () => {
    const h = harness();
    const p = await person(h);
    expect(await states(h, p, p.personalId)).toEqual(NONE);
  });

  it('a Malafat firm’s partner reads the team Malafat manages; an associate reads nothing', async () => {
    const h = await delegatedHarness({ accountantAccess: true });
    const office = await malafatFirm(h);
    const seats: Array<{ subject: string; email: string; role: MalafatRole }> = [
      { subject: 'm-1', email: 'rana@sader.law', role: 'PARTNER' },
      { subject: 'm-2', email: 'omar@sader.law', role: 'ASSOCIATE' },
    ];
    expect((await h.app.request('/v1/integration/members', json({ members: seats }, { authorization: `Bearer ${office.orgKey}`, 'idempotency-key': 'sync-mut-2617' }, 'PUT'))).status).toBe(200);
    const claim = async (subject: string) => {
      const p = await malafatPerson(h, { flag: false });
      await h.store.externalIdentities.claim({ provider: 'MALAFAT', tenantId: office.tenant, subject, userId: p.userId, at: h.now(), audit: [] });
      return p;
    };
    const [partner, associate] = [await claim('m-1'), await claim('m-2')];
    const of = async (cookie: Record<string, string>) => read(await h.app.request('/v1/business-summary', { headers: { ...cookie, 'x-mutaba3a-profile': office.organizationId } }));
    const got = await of(partner.cookie);
    expect(got.team).toMatchObject({ people: 2, invited: 0 });
    expect(await of(associate.cookie)).toEqual(NONE);
  });
});
