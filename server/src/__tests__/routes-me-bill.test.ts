import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, person, read, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/** MUT-2706: /v1/me marks the businesses whose bill on business.brmajiyat.com this person can open. */
const setup = async () => {
  const store = new MemoryLedgerStore();
  const h = accountantHarness({ store, paymentsOpen: true });
  const p = await person(h);
  const first = await businessOf(h, p);
  return { store, h, p, first };
};
const link = (h: AccountantHarness, store: MemoryLedgerStore, p: Person) =>
  store.barmajiyatIdentities.link({ uid: `uid-${p.userId}`, userId: p.userId, proof: 'EMAIL', at: h.now(), audit: [] });
const team = (h: AccountantHarness, store: MemoryLedgerStore, organizationId: string) =>
  store.businessTeams.record({ organizationId, source: 'MIRROR', mirroredMemberIds: [], at: h.now() });
const marked = async (h: AccountantHarness, p: Person) => {
  const me = await read(await h.app.request('/v1/me', { headers: p.auth }));
  return (me.profiles as Loose[]).filter((x) => 'barmajiyatBill' in x).map((x) => x.id);
};

describe('the bill of a business on /v1/me (MUT-2706)', () => {
  it('a linked owner of a business with a team: that business, and never the Personal profile', async () => {
    const { store, h, p, first } = await setup();
    await link(h, store, p);
    await team(h, store, first);
    await team(h, store, p.personalId);
    expect(await marked(h, p)).toEqual([first]);
  });

  it('several businesses: only those with a team', async () => {
    const { store, h, p, first } = await setup();
    const second = await businessOf(h, p);
    await link(h, store, p);
    await team(h, store, second);
    expect(await marked(h, p)).toEqual([second]);
    await team(h, store, first);
    expect((await marked(h, p)).sort()).toEqual([first, second].sort());
  });

  it('no linked Barmajiyat account: none', async () => {
    const { store, h, p, first } = await setup();
    await team(h, store, first);
    expect(await marked(h, p)).toEqual([]);
  });

  it('a business with no Barmajiyat organization: none', async () => {
    const { store, h, p } = await setup();
    await link(h, store, p);
    expect(await marked(h, p)).toEqual([]);
  });
});
