import { describe, expect, it } from 'vitest';
import { periodRange } from '../general-ledger/reports.js';
import { MemoryJournal } from '../repositories/memory-gl-journal.js';
import { accountantHarness, businessOf, idem, json, person, read, shared } from './helpers/accountants.js';

/** MUT-1287: reports over hand-written entries. Today is 2026-11-06. */
async function books() {
  const h = accountantHarness({ generalLedger: { activateWithoutReplay: true }, accountantWrite: true });
  h.store.generalLedger.journal = new MemoryJournal(h.store.generalLedger, { rules: {}, reader: { load: async () => null, dependents: async () => [] } });
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  const accountant = await shared(h, owner, profileId);
  const base = `/v1/clients/${profileId}/ledger`;
  const post = (path: string, body: unknown) => h.app.request(`${base}${path}`, json(body, { ...accountant.auth, ...idem() }));
  const get = (path: string) => h.app.request(`${base}${path}`, { headers: accountant.auth });
  const grants = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
  await h.app.request(`/v1/profiles/${profileId}/accountants/${(grants.items ?? grants)[0].id}/write`, json({ canWrite: true }, owner.auth, 'PUT'));
  expect((await post('/books', {})).status).toBe(201);
  const accounts = (await read(await get('/accounts'))).items as Array<{ id: string; code: string; allowManual: boolean; type: string; parentId: string | null }>;
  const parents = new Set(accounts.map((a) => a.parentId));
  const of = (type: string) => accounts.find((a) => a.type === type && a.allowManual && !parents.has(a.id))!.id;
  const [asset, income, expense] = [of('ASSET'), of('INCOME'), of('EXPENSE')];
  const entry = async (entryDate: string, debit: string, credit: string, amount: string) =>
    expect((await post('/entries', { entryDate, lines: [{ accountId: debit, debit: amount, currency: 'ILS' }, { accountId: credit, credit: amount, currency: 'ILS' }] })).status).toBe(201);
  await entry('2025-12-31', asset, income, '50.00');
  await entry('2026-03-01', asset, income, '1000.00');
  await entry('2026-10-05', expense, asset, '300.00');
  return { get, asset, income, expense };
}

describe('ledger reports (MUT-1287)', () => {
  it('reads a period', () => {
    expect(periodRange('2026-Q4')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(periodRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodRange('2026-13')).toBeNull();
  });

  it('agree with each other: trial balance, profit and loss, balance sheet and account card', async () => {
    const s = await books();
    const trial = await read(await s.get('/reports/trial-balance'));
    expect(trial.totals).toEqual({ opening: '0.00', debit: '1300.00', credit: '1300.00', closing: '0.00' });
    const asset = trial.rows.find((r: { accountId: string }) => r.accountId === s.asset);
    expect(asset).toMatchObject({ opening: '50.00', debit: '1000.00', credit: '300.00', closing: '750.00' });

    const profit = await read(await s.get('/reports/profit-and-loss'));
    expect(profit).toMatchObject({ totalIncome: '1000.00', totalExpenses: '300.00', net: '700.00' });
    const sheet = await read(await s.get('/reports/balance-sheet'));
    expect(sheet).toMatchObject({ totalAssets: '750.00', totalLiabilities: '0.00', earnings: '750.00', totalEquity: '750.00' });
    expect((await read(await s.get('/reports/balance-sheet?to=2025-12-31'))).earnings).toBe('50.00');

    const first = await read(await s.get(`/reports/account-card?accountId=${s.asset}&limit=1`));
    expect(first).toMatchObject({ opening: '50.00', closing: '750.00', items: [{ debit: '1000.00', balance: '1050.00' }] });
    const second = await read(await s.get(`/reports/account-card?accountId=${s.asset}&limit=1&cursor=${first.nextCursor}`));
    expect(second).toMatchObject({ items: [{ credit: '300.00', balance: '750.00' }], nextCursor: null });
    expect((await read(await s.get('/reports/profit-and-loss?period=2026-10'))).net).toBe('-300.00');
    expect((await read(await s.get('/reports/trial-balance?dimension=customer&dimensionId=00000000-0000-4000-8000-000000000000'))).rows).toEqual([]);
  });

  it('answers CSV and PDF in all three languages, and refuses what it cannot make', async () => {
    const s = await books();
    for (const lang of ['ar', 'en', 'he']) {
      for (const report of ['trial-balance', 'profit-and-loss', 'balance-sheet', `account-card`]) {
        const query = `lang=${lang}${report === 'account-card' ? `&accountId=${s.asset}` : ''}`;
        const csv = await s.get(`/reports/${report}?format=csv&${query}`);
        expect([csv.status, csv.headers.get('content-type')]).toEqual([200, 'text/csv; charset=utf-8']);
        expect(await csv.text()).toContain('(ILS)');
        const pdf = await s.get(`/reports/${report}?format=pdf&${query}`);
        expect(pdf.status).toBe(200);
        expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString()).toBe('%PDF');
      }
    }
    expect((await s.get('/reports/trial-balance?period=october')).status).toBe(422);
    expect((await s.get('/reports/trial-balance?basis=cash&dimension=customer&dimensionId=x')).status).toBe(422);
    expect((await s.get('/reports/account-card?accountId=nope')).status).toBe(404);
    const cash = await read(await s.get('/reports/trial-balance?basis=cash'));
    expect(cash).toMatchObject({ basis: 'cash', rows: [] });
  });
});
