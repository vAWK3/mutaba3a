import { describe, expect, it } from 'vitest';
import { customerNames } from '../home/sources/issuing.js';
import type { HomeContext } from '../home/context.js';
import { walkInSalesCustomer, walkInSalesCustomerIdOf } from '../customers/walk-in.js';
import { accountantHarness, businessOf, idem, json, person, read, setIssuesElsewhere, type Loose } from './helpers/accountants.js';

/**
 * MUT-2844: pins what "To issue" answers on the business Home and on Waiting for you (which rows, their order, counts
 * and names), so making its reads faster can't change the answer. The harness's clock is 2026-11-06.
 */
async function setup() {
  const h = accountantHarness({ businessHome: true, invoicingForAll: true, reviewInbox: true, booksCheck: { fx: null } });
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  const on = owner.on(profileId);
  const post = async (path: string, body: unknown) => read(await h.app.request(path, json(body, { ...on, ...idem() })));
  const client = async (name: string) => (await post('/v1/customers', { name })).id as string;
  const income = async (kind: 'received' | 'owed', amount: string, customerId: string, occurredOn: string) => (await post('/v1/income', { kind, amount, currency: 'ILS', occurredOn, customerId })).id as string;
  const get = async (path: string) => read(await h.app.request(path, { headers: on }));
  const clients = { Amal: await client('Amal'), Basma: await client('Basma'), Carmel: await client('Carmel'), Dima: await client('Dima') };
  const entries = {
    amalLate: await income('received', '30.00', clients.Amal, '2026-11-05'),
    amalFirst: await income('received', '10.00', clients.Amal, '2026-10-01'),
    basma: await income('received', '20.00', clients.Basma, '2026-10-02'),
    carmel: await income('received', '40.00', clients.Carmel, '2026-10-03'),
    dima: await income('received', '50.00', clients.Dima, '2026-10-04'),
  };
  return { h, owner, profileId, get, clients, entries };
}

const homeCards = (body: Loose): Loose[] => (body.needsYou.cards as Loose[]).filter((c) => c.type === 'to_issue');
/** Home ranks equal cards by name. */
const card = (customerId: string, name: string, count: number, action: 'issue' | 'attach') => ({
  id: `to_issue:${customerId}`,
  type: 'to_issue',
  urgency: 'open',
  subject: { kind: 'customer', id: customerId, name },
  count,
  target: { route: 'issue', params: { action, customerId } },
});

describe('MUT-2844: To issue answers the same', () => {
  it.each([
    ['ISSUE', false, 'to_issue', 'INVOICE'],
    ['ATTACH', true, 'to_attach', 'ATTACH'],
  ] as const)('%s: Home’s cards and Waiting for you’s group and section', async (action, elsewhere, source, rowAction) => {
    const { h, owner, profileId, get, clients, entries } = await setup();
    if (elsewhere) await setIssuesElsewhere(h, owner, profileId, true);
    const verb = action === 'ISSUE' ? 'issue' : 'attach';

    const home = await get(`/v1/profiles/${profileId}/home`);
    expect(home.needsYou.status).toBe('ok');
    // At most three of a type; the fourth is counted in the overflow.
    expect(homeCards(home)).toMatchObject([card(clients.Amal, 'Amal', 2, verb), card(clients.Basma, 'Basma', 1, verb), card(clients.Carmel, 'Carmel', 1, verb)]);
    expect(home.needsYou.overflow).toMatchObject({ to_issue: 1 });

    const oldestFirst = [
      [entries.amalFirst, 'Amal', '1000'],
      [entries.basma, 'Basma', '2000'],
      [entries.carmel, 'Carmel', '4000'],
      [entries.dima, 'Dima', '5000'],
      [entries.amalLate, 'Amal', '3000'],
    ];
    const rows = (items: Loose[]) => items.map((i) => [i.opens.id, i.party, i.amountMinor]);
    const group = (await get('/v1/waiting')).groups.find((g: Loose) => g.source === source);
    expect(group.count).toBe(5);
    expect(rows(group.items)).toEqual(oldestFirst.slice(0, group.items.length));
    expect(group.items.every((i: Loose) => i.action === rowAction)).toBe(true);
    const section = await get(`/v1/waiting/${source}`);
    expect(section.count).toBe(5);
    expect(rows(section.items)).toEqual(oldestFirst);
  });

  it('names: archived customers keep theirs; the walk-in account and strangers have none', async () => {
    const { h, profileId, clients } = await setup();
    const amal = (await h.store.customers.getById(profileId, clients.Amal))!;
    expect((await h.store.customers.archive(profileId, amal.id, h.now()))?.status).toBe('ARCHIVED');
    const walkIn = walkInSalesCustomerIdOf(profileId);
    const ctx = { store: h.store, organization: (await h.store.organizations.getById(profileId))! } as unknown as HomeContext;
    expect(walkInSalesCustomer(profileId, h.now()).id).toBe(walkIn);
    const names = await customerNames(ctx, [clients.Amal, clients.Basma, walkIn, '00000000-0000-4000-8000-000000000000']);
    expect(Object.fromEntries(names)).toEqual({ [clients.Amal]: 'Amal', [clients.Basma]: 'Basma' });
  });
});
