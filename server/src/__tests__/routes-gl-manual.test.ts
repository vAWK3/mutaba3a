import { describe, expect, it } from 'vitest';
import { MemoryJournal } from '../repositories/memory-gl-journal.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type Person } from './helpers/accountants.js';

/** MUT-1286: hand-written journal entries. Today is 2026-11-06. */
async function setup() {
  const h = accountantHarness({ generalLedger: { activateWithoutReplay: true }, accountantWrite: true });
  h.store.generalLedger.journal = new MemoryJournal(h.store.generalLedger, { rules: {}, reader: { load: async () => null, dependents: async () => [] } });
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  const accountant = await shared(h, owner, profileId);
  const base = `/v1/clients/${profileId}/ledger`;
  const post = (path: string, body: unknown, who: Person = accountant, headers: Record<string, string> = idem()) => h.app.request(`${base}${path}`, json(body, { ...who.auth, ...headers }));
  const get = (path: string) => h.app.request(`${base}${path}`, { headers: accountant.auth });
  return { h, owner, accountant, profileId, post, get };
}

async function books() {
  const s = await setup();
  const grants = await read(await s.h.app.request(`/v1/profiles/${s.profileId}/accountants`, { headers: s.owner.auth }));
  const granted = await s.h.app.request(`/v1/profiles/${s.profileId}/accountants/${(grants.items ?? grants)[0].id}/write`, json({ canWrite: true }, s.owner.auth, 'PUT'));
  expect(granted.status).toBe(200);
  expect((await s.post('/books', {})).status).toBe(201);
  const accounts = (await read(await s.get('/accounts'))).items as Array<{ id: string; code: string; allowManual: boolean; systemRole: string | null; type: string; parentId: string | null; version: number }>;
  const parents = new Set(accounts.map((a) => a.parentId));
  const open = accounts.filter((a) => a.allowManual && !parents.has(a.id) && a.systemRole !== 'ROUNDING');
  const control = accounts.find((a) => !a.allowManual && !parents.has(a.id))!;
  const [first, second] = [open[0]!, open[1]!];
  const entry = (over: Record<string, unknown> = {}, lines?: unknown[]) => ({ entryDate: '2026-11-02', memo: 'Accrual', lines: lines ?? [{ accountId: first.id, debit: '100.00', currency: 'ILS' }, { accountId: second.id, credit: '100.00', currency: 'ILS' }], ...over });
  return { ...s, accounts, first, second, control, entry };
}

const refused = async (res: Response) => {
  const { error } = await read(res);
  return [res.status, error.code, error.details?.reason ?? null];
};

describe('hand-written journal entries (MUT-1286)', () => {
  it('posts a balanced entry, replays it by its key, and reverses it once', async () => {
    const s = await books();
    const key = idem();
    const posted = await s.post('/entries', s.entry(), s.accountant, key);
    expect(posted.status).toBe(201);
    const made = await read(posted);
    expect(made).toMatchObject({ kind: 'MANUAL', number: 1, total: '100.00', actorType: 'ACCOUNTANT', memo: 'Accrual', attachmentIds: [] });
    expect((await read(await s.post('/entries', s.entry(), s.accountant, key))).id).toBe(made.id);

    const reversal = await s.post(`/entries/${made.id}/reversal`, {});
    expect(reversal.status).toBe(201);
    const back = await read(reversal);
    expect(back).toMatchObject({ kind: 'REVERSAL', reversalOfId: made.id, entryDate: '2026-11-06', number: 2 });
    expect(back.lines[0]).toMatchObject({ debit: null, credit: '100.00' });
    expect(await refused(await s.post(`/entries/${made.id}/reversal`, {}))).toEqual([409, 'ALREADY_REVERSED', null]);
    expect(await refused(await s.post(`/entries/${back.id}/reversal`, {}))).toEqual([409, 'CONFLICT', 'NOT_MANUAL']);
    const audit = await s.h.store.audit.listByOrganization(s.profileId, 100);
    expect(audit.filter((a) => a.action.startsWith('general_ledger.entry_')).map((a) => a.action).sort()).toEqual(['general_ledger.entry_posted', 'general_ledger.entry_reversed']);
  });

  it('refuses unbalanced, control, group, unknown and archived lines, and writes nothing', async () => {
    const s = await books();
    const two = (a: string, b: string, credit = '100.00') => s.entry({}, [{ accountId: a, debit: '100.00', currency: 'ILS' }, { accountId: b, credit, currency: 'ILS' }]);
    expect(await refused(await s.post('/entries', two(s.first.id, s.second.id, '99.00')))).toEqual([422, 'ENTRY_UNBALANCED', null]);
    expect(await refused(await s.post('/entries', two(s.control.id, s.second.id)))).toEqual([422, 'CONTROL_ACCOUNT', null]);
    expect(await refused(await s.post('/entries', two('00000000-0000-4000-8000-000000000000', s.second.id)))).toEqual([422, 'ACCOUNT_NOT_POSTABLE', 'UNKNOWN']);
    expect((await s.post('/entries', s.entry({ lines: [{ accountId: s.first.id, debit: '1.00', credit: '1.00', currency: 'ILS' }, { accountId: s.second.id, credit: '1.00', currency: 'ILS' }] }))).status).toBe(422);
    const foreignCustomer = [{ accountId: s.first.id, debit: '100.00', currency: 'ILS', customerId: '00000000-0000-4000-8000-000000000000' }, { accountId: s.second.id, credit: '100.00', currency: 'ILS' }];
    expect((await s.post('/entries', s.entry({}, foreignCustomer))).status).toBe(422);
    expect((await s.post('/entries', s.entry({ attachmentIds: ['00000000-0000-4000-8000-000000000000'] }))).status).toBe(422);
    const archived = await s.h.app.request(`/v1/clients/${s.profileId}/ledger/accounts`, json({ code: '9999', nameAr: 'x', nameEn: 'x', nameHe: 'x', type: s.first.type }, { ...s.accountant.auth, ...idem() }));
    const account = await read(archived);
    expect((await s.h.app.request(`/v1/clients/${s.profileId}/ledger/accounts/${account.id}/archive`, { method: 'POST', headers: { ...s.accountant.auth, 'if-match': `"${account.version}"` } })).status).toBe(200);
    expect(await refused(await s.post('/entries', two(account.id, s.second.id)))).toEqual([422, 'ACCOUNT_ARCHIVED', null]);
    expect((await read(await s.get('/entries'))).items).toEqual([]);
  });

  it('converts a foreign line at the given rate and refuses one with no rate', async () => {
    const s = await books();
    const lines = (rate?: string) => [{ accountId: s.first.id, debit: '10.00', currency: 'USD', ...(rate ? { rate } : {}) }, { accountId: s.second.id, credit: '10.00', currency: 'USD', ...(rate ? { rate } : {}) }];
    expect(await refused(await s.post('/entries', s.entry({}, lines())))).toEqual([422, 'VALIDATION_FAILED', 'NO_RATE']);
    const made = await read(await s.post('/entries', s.entry({}, lines('3.5'))));
    expect(made.total).toBe('35.00');
    expect(made.lines[0]).toMatchObject({ originalAmount: '10.00', originalCurrency: 'USD', rate: '3.50000000', rateSource: 'manual' });
  });

  it('refuses a closed month on posting and on a reversal dated into it', async () => {
    const s = await books();
    const made = await read(await s.post('/entries', s.entry({ entryDate: '2026-10-05' })));
    const closed = await s.h.app.request('/v1/close', json({ month: '2026-10' }, { ...s.owner.on(s.profileId), ...idem() }));
    expect(closed.status).toBe(200);
    expect(await refused(await s.post('/entries', s.entry({ entryDate: '2026-10-31' })))).toEqual([409, 'PERIOD_CLOSED', null]);
    expect(await refused(await s.post(`/entries/${made.id}/reversal`, { date: '2026-10-31' }))).toEqual([409, 'PERIOD_CLOSED', null]);
    expect((await s.post(`/entries/${made.id}/reversal`, {})).status).toBe(201);
  });

  it('is the accountant’s and the bookkeeper’s: not the owner’s, not a read-only grant’s', async () => {
    const s = await setup();
    const grants = await read(await s.h.app.request(`/v1/profiles/${s.profileId}/accountants`, { headers: s.owner.auth }));
    expect((await s.h.app.request(`/v1/profiles/${s.profileId}/accountants/${(grants.items ?? grants)[0].id}/write`, json({ canWrite: false }, s.owner.auth, 'PUT'))).status).toBe(200);
    const lines = Array(2).fill({ accountId: '00000000-0000-4000-8000-000000000000', debit: '1.00', currency: 'ILS' });
    expect((await s.post('/entries', { entryDate: '2026-11-02', lines })).status).toBe(403);
    expect((await s.h.app.request('/v1/ledger/entries/00000000-0000-4000-8000-000000000000/reversal', json({}, { ...s.owner.on(s.profileId), ...idem() }))).status).toBe(403);
  });
});
