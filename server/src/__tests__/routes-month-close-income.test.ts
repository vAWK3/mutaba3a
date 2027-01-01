import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1452 (overrides D11): a closed month locks income, payments and receivables, and the close works on a business
 * an accountant serves. Today is 2026-11-06, so October is the last month that has ended.
 */
const call = (h: AccountantHarness, p: Person, profileId: string, path: string, body?: unknown, method = 'POST', extra: Record<string, string> = {}) =>
  h.app.request(path, body === undefined ? { method, headers: { ...p.on(profileId), ...idem(), ...extra } } : json(body, { ...p.on(profileId), ...idem(), ...extra }, method));

async function served() {
  const h = accountantHarness();
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  await shared(h, owner, profileId);
  const client = await read(await call(h, owner, profileId, '/v1/customers', { name: 'Haddad' }));
  const income = (kind: 'owed' | 'received', occurredOn: string) => call(h, owner, profileId, '/v1/income', { kind, amount: '100.00', currency: 'ILS', occurredOn, customerId: client.id });
  const close = () => call(h, owner, profileId, '/v1/close', { month: '2026-10' });
  return { h, owner, profileId, income, close };
}

const closedMonth = async (res: Response) => {
  expect(res.status).toBe(409);
  const { error } = await read(res);
  expect(error.code).toBe('PERIOD_CLOSED');
  expect(error.details.month).toBe('2026-10');
};

describe('month close on income (MUT-1452)', () => {
  it('a business closes a month with or without an accountant (MUT-2817); a personal profile can’t', async () => {
    const { h, owner, close } = await served();
    expect((await close()).status).toBe(200);
    const alone = await businessOf(h, owner, 'Alone Studio');
    expect((await call(h, owner, alone, '/v1/close', { month: '2026-10' })).status).toBe(200);
    expect((await call(h, owner, owner.personalId, '/v1/close', { month: '2026-10' })).status).toBe(409);
  });

  it('refuses a new, moved, deleted or reversed entry dated in the closed month, and lets today’s money settle an old Owed', async () => {
    const { h, owner, profileId, income, close } = await served();
    const oldOwed = await read(await income('owed', '2026-10-10'));
    const oldMoney = await read(await income('received', '2026-10-11'));
    const newOwed = await read(await income('owed', '2026-11-02'));
    expect((await close()).status).toBe(200);

    await closedMonth(await income('owed', '2026-10-20'));
    await closedMonth(await income('received', '2026-10-20'));
    // Old date and new date both count.
    await closedMonth(await call(h, owner, profileId, `/v1/income/${oldOwed.id}`, { occurredOn: '2026-11-03' }, 'PATCH', { 'if-match': '"1"' }));
    await closedMonth(await call(h, owner, profileId, `/v1/income/${newOwed.id}`, { occurredOn: '2026-10-03' }, 'PATCH', { 'if-match': '"1"' }));
    await closedMonth(await call(h, owner, profileId, `/v1/income/${oldOwed.id}`, undefined, 'DELETE'));
    await closedMonth(await call(h, owner, profileId, `/v1/income/${oldMoney.id}`, undefined, 'DELETE'));
    await closedMonth(await call(h, owner, profileId, `/v1/payments/${oldMoney.id}/reverse`, { reason: 'wrong' }));
    await closedMonth(await call(h, owner, profileId, `/v1/receivables/${oldOwed.id}/write-off`, { date: '2026-10-25' }));

    // Money received today pays the old Owed.
    const settled = await call(h, owner, profileId, `/v1/receivables/${oldOwed.id}/settle`, { amount: '100.00', method: 'CASH', paidAt: '2026-11-06' });
    expect(settled.status).toBe(201);

    expect((await call(h, owner, profileId, '/v1/close/reopen', { month: '2026-10', reason: 'late receipt' })).status).toBe(200);
    expect((await income('received', '2026-10-20')).status).toBe(201);
  });

  it('MUT-2832: the same request saves once the month is reopened, one time', async () => {
    const { h, owner, profileId, close } = await served();
    const client = await read(await call(h, owner, profileId, '/v1/customers', { name: 'Nour Design' }));
    expect((await close()).status).toBe(200);
    const body = { kind: 'received', amount: '70.00', currency: 'ILS', occurredOn: '2026-10-20', customerId: client.id };
    const again = () => call(h, owner, profileId, '/v1/income', body, 'POST', { 'idempotency-key': 'the-form-is-still-open' });
    await closedMonth(await again());
    await closedMonth(await again());
    expect((await call(h, owner, profileId, '/v1/close/reopen', { month: '2026-10', reason: 'late receipt' })).status).toBe(200);
    const saved = await again();
    expect(saved.status).toBe(201);
    const replay = await again();
    expect([replay.status, replay.headers.get('idempotent-replayed'), (await read(replay)).id]).toEqual([201, 'true', (await read(saved)).id]);
    expect((await h.store.payments.list(profileId, { customerId: client.id }, { limit: 10, cursor: null })).items).toHaveLength(1);
  });
});
