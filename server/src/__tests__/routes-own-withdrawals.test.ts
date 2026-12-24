import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../config.js';
import { CachedFxRates } from '../fx-rates.js';
import { OWN_WITHDRAWAL_ENDPOINTS } from '../own-withdrawals/access.js';
import { readProfileFigures } from '../summaries/profile-figures.js';
import type { BusinessType } from '../tax-identity/business-type.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type Loose, type Person } from './helpers/accountants.js';
import { apiKeyOn, coOwnerOf, memberAs } from './helpers/payroll.js';

/**
 * MUT-2452 (epic MUT-2445, ADR-750 d5): Pay yourself over the routes. Lina owns Lina Studio, a sole trader's business, and
 * the clock is at 10 December 2026.
 */
const DECEMBER = new Date('2026-12-10T09:00:00Z');
const RATES = new CachedFxRates({ source: { latest: async () => ({ rateDate: '2026-12-09', perEur: { USD: 1, ILS: 4 } }) }, ttlMs: 60_000, now: () => DECEMBER });
const PATH = '/v1/own-withdrawals';
type Headers = Record<string, string>;

async function world(over: Parameters<typeof accountantHarness>[0] = {}, type: BusinessType | null = 'EXEMPT') {
  const h = accountantHarness({ ownWithdrawals: true, savingsGoals: true, budget: true, accountantWrite: true, fxRates: RATES, ...over });
  h.setNow(DECEMBER);
  const lina = await person(h, { displayName: 'Lina' });
  const studio = await businessOf(h, lina, 'Lina Studio');
  const setType = async (businessType: BusinessType, profileId = studio) => {
    const current = await h.store.taxIdentities.get(profileId);
    await h.store.taxIdentities.put(profileId, { legalName: null, tradeName: null, businessType, incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null }, current?.version ?? null, h.now());
  };
  if (type) await setType(type);
  const as = (headers: Headers) => async (method: string, path: string, body?: unknown, version?: number, key: Headers = idem()): Promise<Response> => {
    const all = { ...headers, ...key, ...(version ? { 'if-match': String(version) } : {}) };
    return h.app.request(path, body === undefined ? { method, headers: all } : json(body, all, method));
  };
  const you = as(lina.on(lina.personalId));
  const business = as(lina.on(studio));
  const ok = async (res: Promise<Response>): Promise<Loose> => {
    const r = await res;
    if (r.status >= 300) throw new Error(`${r.status} ${await r.text()}`);
    return read(r);
  };
  const pay = async (body: Record<string, unknown> = {}, from = business) => ok(from('POST', PATH, { amount: '10000.00', currency: 'ILS', ...body }));
  const items = async (send = business) => (await ok(send('GET', PATH))).items as Loose[];
  const on = (who: Person, profileId = studio) => as(who.on(profileId));
  return { h, lina, studio, setType, as, on, you, business, ok, pay, items };
}
const refusal = async (res: Response) => { const { error } = await read(res); return `${res.status} ${error.details?.reason ?? error.code}`; };

describe('the switch', () => {
  it('off: 404 on every route, nothing in /v1/me, and records made while it was on are read by no total', async () => {
    const w = await world();
    await w.pay();
    const off = accountantHarness({ store: w.h.store, budget: true, savingsGoals: true, fxRates: RATES });
    off.setNow(DECEMBER);
    const get = async (path: string) => off.app.request(path, { headers: w.lina.on(w.lina.personalId) });
    for (const endpoint of OWN_WITHDRAWAL_ENDPOINTS) {
      const [method, path] = endpoint.split(' ') as [string, string];
      const headers = { ...w.lina.on(w.studio), ...idem(), 'if-match': '1' };
      const url = path.replace(/:\w+/g, randomUUID());
      expect((await off.app.request(url, method === 'POST' || method === 'PATCH' ? json({}, headers, method) : { method, headers })).status, endpoint).toBe(404);
    }
    expect((await read(await get('/v1/me'))).user.features).not.toContain('own_withdrawals');
    expect((await read(await get('/v1/summaries/activity'))).currencies).toEqual([]);
    expect((await read(await get('/v1/entries?include=own_withdrawals'))).items).toEqual([]);
    expect((await w.ok(w.you('GET', '/v1/me'))).user.features).toContain('own_withdrawals');
  });
  it('config: false unless OWN_WITHDRAWALS=true', () => {
    const base = { NODE_ENV: 'test', DATABASE_URL: 'postgresql://u:p@localhost:5432/db', MUTABA3A_ADMIN_TOKEN: 'x'.repeat(32), API_KEY_ENVIRONMENT: 'test', SESSION_TOKEN_PEPPER: 's'.repeat(32) };
    expect([loadConfig(base).OWN_WITHDRAWALS, loadConfig({ ...base, OWN_WITHDRAWALS: 'true' }).OWN_WITHDRAWALS]).toEqual([false, true]);
  });
});

describe('one record, two sides', () => {
  it('recorded on the business: money taken out there, income on You', async () => {
    const w = await world();
    const { withdrawal, similar } = await w.pay({ occurredOn: '2026-12-09', note: 'December' });
    expect(withdrawal).toMatchObject({ business: { id: w.studio, name: 'Lina Studio' }, amount: '10000.00', currency: 'ILS', occurredOn: '2026-12-09', by: { name: 'Lina', you: true }, note: 'December', noteShared: true, canEdit: true, version: 1 });
    expect(similar).toEqual([]);
    expect(await w.items()).toEqual([withdrawal]);
    expect(await w.items(w.you)).toEqual([withdrawal]);
    expect(await w.ok(w.you('GET', `${PATH}/${withdrawal.id}`))).toEqual(withdrawal);
    expect((await w.ok(w.you('GET', PATH))).totals).toEqual([{ currency: 'ILS', total: '10000.00' }]);
  });
  it('recorded from You, naming the business', async () => {
    const w = await world();
    expect(await refusal(await w.you('POST', PATH, { amount: '1.00', currency: 'ILS' }))).toBe('422 BUSINESS_REQUIRED');
    const { withdrawal } = await w.pay({ businessId: w.studio }, w.you);
    expect(withdrawal).toMatchObject({ business: { id: w.studio }, occurredOn: '2026-12-10' });
    expect((await w.items()).map((i) => i.id)).toEqual([withdrawal.id]);
    expect(await refusal(await w.business('POST', PATH, { amount: '1.00', currency: 'ILS', businessId: w.lina.personalId }))).toBe('422 BUSINESS_MISMATCH');
  });
  it('is corrected and undone from either side, and both follow', async () => {
    const w = await world();
    const { withdrawal } = await w.pay();
    const path = `${PATH}/${withdrawal.id}`;
    expect(await w.ok(w.you('PATCH', path, { amount: '9000.00', occurredOn: '2026-12-01' }, 1))).toMatchObject({ amount: '9000.00', occurredOn: '2026-12-01', version: 2 });
    expect((await w.items())[0]).toMatchObject({ amount: '9000.00', version: 2 });
    expect(await refusal(await w.business('PATCH', path, { amount: '1.00' }, 1))).toBe('409 VERSION_MISMATCH');
    expect(await refusal(await w.business('DELETE', path, undefined, 1))).toBe('409 VERSION_MISMATCH');
    expect((await w.business('PATCH', path, { currency: 'USD' }, 2)).status).toBe(422);
    expect(await w.ok(w.you('DELETE', path, undefined, 2))).toEqual({ id: withdrawal.id });
    expect([await w.items(), await w.items(w.you)]).toEqual([[], []]);
  });
  it('sent twice with one key, it is made once; every write needs a key', async () => {
    const w = await world();
    const key = idem();
    const body = { amount: '10.00', currency: 'ILS' };
    const [a, b] = [await w.business('POST', PATH, body, undefined, key), await w.business('POST', PATH, body, undefined, key)];
    expect([a.status, b.status, b.headers.get('idempotent-replayed')]).toEqual([201, 201, 'true']);
    expect(await w.items()).toHaveLength(1);
    const { id } = (await w.items())[0];
    for (const [method, path, sent] of [['POST', PATH, body], ['PATCH', `${PATH}/${id}`, { amount: '1.00' }], ['DELETE', `${PATH}/${id}`]] as const) expect((await w.business(method, path, sent, 1, {})).status, method).toBe(422);
  });
  it.each([
    [{ amount: '0.00' }, 'AMOUNT_INVALID'],
    [{ amount: '-1.00' }, 'AMOUNT_INVALID'],
    [{ amount: '1.234' }, 'AMOUNT_INVALID'],
    [{ occurredOn: '2026-12-12' }, 'DATE_FUTURE'],
    [{ occurredOn: '2026-02-30' }, 'DATE_INVALID'],
  ])('refuses %j', async (over, want) => {
    const w = await world();
    expect(await refusal(await w.business('POST', PATH, { amount: '1.00', currency: 'ILS', ...over }))).toBe(`422 ${want}`);
    expect(await w.items()).toEqual([]);
  });
  it('lists a range, a year back by default, with each currency’s own total', async () => {
    const w = await world();
    await w.pay({ occurredOn: '2026-12-01' });
    await w.pay({ occurredOn: '2026-12-02', amount: '50.00', currency: 'USD' });
    await w.pay({ occurredOn: '2025-11-30' });
    const list = await w.ok(w.business('GET', PATH));
    expect(list).toMatchObject({ from: '2025-12-01', to: '2026-12-11', totals: [{ currency: 'ILS', total: '10000.00' }, { currency: 'USD', total: '50.00' }] });
    expect((await w.ok(w.business('GET', `${PATH}?from=2025-11-01&to=2025-11-30`))).items).toHaveLength(1);
    expect(await refusal(await w.business('GET', `${PATH}?from=2026-12-02&to=2026-12-01`))).toBe('422 END_BEFORE_START');
    expect(await refusal(await w.business('GET', `${PATH}?from=2020-01-01&to=2026-12-01`))).toBe('422 RANGE_TOO_LONG');
  });
});

describe('sole traders only (Basel, 2026-12-24)', () => {
  it.each(['LICENSED', 'EXEMPT'] as const)('%s pays themselves', async (type) => {
    const w = await world({}, type);
    expect((await w.business('POST', PATH, { amount: '1.00', currency: 'ILS' })).status).toBe(201);
  });
  it.each(['COMPANY', 'PARTNERSHIP', 'NONPROFIT'] as const)('%s is refused, from both sides, with the type', async (type) => {
    const w = await world({}, type);
    for (const res of [await w.business('POST', PATH, { amount: '1.00', currency: 'ILS' }), await w.you('POST', PATH, { amount: '1.00', currency: 'ILS', businessId: w.studio })]) {
      expect(res.status).toBe(409);
      expect((await read(res)).error.details).toEqual({ reason: 'NOT_SOLE_TRADER', businessType: type });
    }
  });
  it('no type given yet has its own reason', async () => {
    const w = await world({}, null);
    expect(await refusal(await w.business('POST', PATH, { amount: '1.00', currency: 'ILS' }))).toBe('409 BUSINESS_TYPE_MISSING');
    await w.setType('LICENSED');
    expect((await w.business('POST', PATH, { amount: '1.00', currency: 'ILS' })).status).toBe(201);
  });
  it('once it becomes a company, old records stay and are corrected or undone; no new ones', async () => {
    const w = await world();
    const { withdrawal } = await w.pay();
    await w.setType('COMPANY');
    expect(await w.items(w.you)).toHaveLength(1);
    expect(await w.ok(w.business('PATCH', `${PATH}/${withdrawal.id}`, { amount: '1.00', occurredOn: '2026-12-02', note: 'x' }, 1))).toMatchObject({ amount: '1.00', note: 'x' });
    expect(await refusal(await w.business('POST', PATH, { amount: '1.00', currency: 'ILS' }))).toBe('409 NOT_SOLE_TRADER');
    expect((await w.business('DELETE', `${PATH}/${withdrawal.id}`, undefined, 2)).status).toBe(200);
  });
  it('another profile typed Personal is not a business', async () => {
    const w = await world();
    const home = (await w.ok(w.as(w.lina.auth)('POST', '/v1/profiles', { name: 'Home', type: 'PERSONAL', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }))).id as string;
    expect(await refusal(await w.you('POST', PATH, { amount: '1.00', currency: 'ILS', businessId: home }))).toBe('409 NOT_A_BUSINESS');
  });
});

describe('who sees and who writes', () => {
  it('each co-owner records and changes only their own; both see that money was taken, and by whom', async () => {
    const w = await world();
    const rana = await coOwnerOf(w.h as never, w.studio);
    const partner = w.on(rana);
    const { withdrawal: hers } = await w.pay({ amount: '4000.00' }, partner);
    const { withdrawal: mine } = await w.pay();
    const seen = await w.items(partner);
    expect(seen.map((i) => [i.amount, i.by, i.canEdit]).sort()).toEqual([['10000.00', { name: 'Lina', you: false }, false], ['4000.00', { name: 'Rana Partner', you: true }, true]]);
    for (const [send, id] of [[partner, mine.id], [w.business, hers.id]] as const) {
      expect(await refusal(await send('PATCH', `${PATH}/${id}`, { amount: '1.00' }, 1))).toBe('403 NOT_YOURS');
      expect(await refusal(await send('DELETE', `${PATH}/${id}`, undefined, 1))).toBe('403 NOT_YOURS');
    }
    // On You, only one's own.
    expect((await w.items(w.you)).map((i) => i.id)).toEqual([mine.id]);
    expect((await w.items(w.as(rana.on(rana.personalId)))).map((i) => i.id)).toEqual([hers.id]);
    expect((await w.you('GET', `${PATH}/${hers.id}`)).status).toBe(404);
  });
  it('nothing about You reaches the business: not its id, and not a note written there', async () => {
    const w = await world();
    const accountant = await shared(w.h, w.lina, w.studio);
    const rana = await coOwnerOf(w.h as never, w.studio);
    const { withdrawal } = await w.pay({ businessId: w.studio, note: 'Ring for Noor' }, w.you);
    expect(withdrawal).toMatchObject({ note: 'Ring for Noor', noteShared: false });
    for (const send of [w.on(accountant), w.on(rana)]) {
      for (const path of [PATH, `${PATH}/${withdrawal.id}`]) {
        const text = await (await send('GET', path)).text();
        expect(text).toContain('"amount":"10000.00"');
        expect(text).not.toContain('Ring for Noor');
        expect(text).not.toContain(w.lina.personalId);
      }
    }
    // Lina sees her own on both sides, and that others don't.
    expect((await w.items())[0]).toMatchObject({ note: 'Ring for Noor', noteShared: false });
    // Written again on the business, it is the business's.
    await w.ok(w.business('PATCH', `${PATH}/${withdrawal.id}`, { note: 'December' }, 1));
    expect((await w.items(w.on(accountant)))[0]).toMatchObject({ note: 'December', noteShared: null, by: { name: 'Lina', you: false } });
  });
  it('an accountant reads and never records, even with write access; a bookkeeper reads; a submitter sees nothing', async () => {
    const w = await world();
    const { withdrawal } = await w.pay();
    const accountant = w.on(await shared(w.h, w.lina, w.studio));
    const bookkeeper = w.on(await memberAs(w.h as never, w.studio, 'BOOKKEEPER'));
    const submitter = w.on(await memberAs(w.h as never, w.studio, 'SUBMITTER'));
    for (const send of [accountant, bookkeeper]) {
      expect(await w.items(send)).toHaveLength(1);
      expect(await refusal(await send('POST', PATH, { amount: '1.00', currency: 'ILS' }))).toBe('403 NOT_OWNER');
      expect((await send('PATCH', `${PATH}/${withdrawal.id}`, { amount: '1.00' }, 1)).status).toBe(403);
      expect((await send('DELETE', `${PATH}/${withdrawal.id}`, undefined, 1)).status).toBe(403);
    }
    expect((await submitter('GET', PATH)).status).toBe(403);
    expect((await submitter('POST', PATH, { amount: '1.00', currency: 'ILS' })).status).toBe(403);
  });
  it('only from a business they own: a stranger’s is 404, one they staff 403', async () => {
    const w = await world();
    const stranger = await person(w.h);
    const staff = await memberAs(w.h as never, w.studio, 'BOOKKEEPER');
    const from = (who: Person) => w.as(who.on(who.personalId))('POST', PATH, { amount: '1.00', currency: 'ILS', businessId: w.studio });
    expect((await from(stranger)).status).toBe(404);
    expect(await refusal(await from(staff))).toBe('403 NOT_OWNER');
    expect(await w.items()).toEqual([]);
  });
  it('an accountant with an old grant on You, an API key: none of it is theirs', async () => {
    const w = await world();
    await w.pay();
    const accountant = await shared(w.h, w.lina, w.lina.personalId);
    expect((await w.on(accountant, w.lina.personalId)('GET', PATH)).status).toBe(404);
    expect((await w.as(await apiKeyOn(w.h as never))('GET', PATH)).status).toBe(403);
  });
  it('the audit trail names no amount, date or note', async () => {
    const w = await world();
    const { withdrawal } = await w.pay({ note: 'December' });
    await w.ok(w.you('PATCH', `${PATH}/${withdrawal.id}`, { amount: '1.00', note: 'x' }, 1));
    await w.ok(w.business('DELETE', `${PATH}/${withdrawal.id}`, undefined, 2));
    const events = (w.h.store as unknown as { events: Array<{ action: string; organizationId: string; metadata: unknown }> }).events.filter((e) => e.action.startsWith('own_withdrawal.'));
    expect(events.map((e) => [e.action, e.organizationId, e.metadata])).toEqual([
      ['own_withdrawal.recorded', w.studio, { from: 'BUSINESS' }],
      ['own_withdrawal.changed', w.studio, { from: 'YOU', fields: ['amount', 'note'] }],
      ['own_withdrawal.undone', w.studio, { from: 'BUSINESS' }],
    ]);
  });
});

describe('the business’s figures', () => {
  it('its totals, profit, entries and expenses are what they were', async () => {
    const w = await world();
    await w.ok(w.business('POST', '/v1/income', { kind: 'received', amount: '15000.00', currency: 'ILS', occurredOn: '2026-12-02' }));
    await w.ok(w.business('POST', '/v1/expenses', { occurredOn: '2026-12-03', amount: '200.00', currency: 'ILS', title: 'Paper' }));
    const range = 'from=2026-12-01&to=2026-12-31';
    const figures = () => Promise.all([`/v1/summaries/activity?${range}`, `/v1/summaries/expenses?${range}`, `/v1/summaries/organization`, `/v1/summaries/period?${range}`, '/v1/expenses', '/v1/profile-entries', '/v1/budgets/suggestions?year=2027'].map(async (path) => {
      const res = await w.business('GET', path);
      expect(res.status, path).toBe(200);
      return res.text();
    }));
    const before = await figures();
    await w.pay();
    expect(await figures()).toEqual(before);
  });
});

describe('You’s figures', () => {
  it('it came in: this month, in the history, and with no client', async () => {
    const w = await world();
    await w.pay({ occurredOn: '2026-11-05' });
    const { withdrawal } = await w.pay();
    const activity = async () => w.ok(w.you('GET', '/v1/summaries/activity?from=2026-12-01&to=2026-12-31'));
    const now = await activity();
    expect(now).toMatchObject({ dataSince: '2026-11-05', currencies: [{ currency: 'ILS', received: '10000.00', spent: '0.00', byCustomer: [{ customerId: null, total: '10000.00' }] }] });
    expect(now.history.at(-2).currencies[0].received).toBe('10000.00');
    await w.ok(w.you('DELETE', `${PATH}/${withdrawal.id}`, undefined, 1));
    expect((await activity()).currencies).toEqual([]);
  });
  it('earlierData sees one from before the window', async () => {
    const w = await world();
    await w.pay({ occurredOn: '2025-01-05' });
    expect((await w.ok(w.you('GET', '/v1/summaries/activity?from=2026-12-01&to=2026-12-31'))).earlierData).toBe(true);
  });
  it('it is the income a goal’s month is read from', async () => {
    const w = await world();
    for (const m of ['2026-09', '2026-10', '2026-11']) {
      await w.pay({ occurredOn: `${m}-01` });
      await w.ok(w.you('POST', '/v1/expenses', { occurredOn: `${m}-05`, amount: '8000.00', currency: 'ILS', title: 'x' }));
    }
    expect((await w.ok(w.you('GET', '/v1/savings-goals'))).month).toMatchObject({ basis: 'history', income: '10000.00', spending: '8000.00', left: '2000.00' });
  });
  it('the feed has it once, on You, only when asked, and pages exactly', async () => {
    const w = await world();
    for (const day of ['01', '03', '05', '07', '09']) await w.pay({ occurredOn: `2026-12-${day}`, amount: `${Number(day)}.00`, ...(day === '05' ? { note: 'n' } : {}) });
    for (const day of ['02', '04', '06']) await w.ok(w.you('POST', '/v1/expenses', { occurredOn: `2026-12-${day}`, amount: '1.00', currency: 'ILS', title: day }));
    const send = w.as(w.lina.auth);
    expect((await w.ok(send('GET', '/v1/entries?order=occurredOn'))).items).toHaveLength(3);
    const days: string[] = [];
    for (let cursor: string | null = ''; cursor !== null; ) {
      const page: Loose = await w.ok(send('GET', `/v1/entries?order=occurredOn&include=own_withdrawals&limit=3${cursor ? `&cursor=${cursor}` : ''}`));
      expect(page.items.length).toBeLessThanOrEqual(3);
      days.push(...page.items.map((i: Loose) => (i.kind === 'own_withdrawal' ? i.withdrawal.occurredOn : i.expense.occurredOn)));
      cursor = page.nextCursor;
    }
    expect(days).toEqual(['09', '07', '06', '05', '04', '03', '02', '01'].map((d) => `2026-12-${d}`));
    const all = await w.ok(send('GET', '/v1/entries?include=own_withdrawals&limit=100'));
    expect(all.items).toHaveLength(8);
    expect(all.items.find((i: Loose) => i.withdrawal?.occurredOn === '2026-12-05')).toMatchObject({ kind: 'own_withdrawal', profileId: w.lina.personalId, withdrawal: { businessId: w.studio, businessName: 'Lina Studio', amount: '5.00', note: 'n' } });
    // Only the business asked for: it isn't its income.
    expect((await w.ok(send('GET', `/v1/entries?include=own_withdrawals&profileId=${w.studio}`))).items).toEqual([]);
    expect((await w.ok(send('GET', '/v1/entries?order=occurredOn&include=own_withdrawals&occurredFrom=2026-12-03&occurredBefore=2026-12-06'))).items).toHaveLength(3);
  });
});

describe('profiles added together count it as nothing', () => {
  it('the verdict and the monthly summary’s figures are what they were', async () => {
    const w = await world();
    await w.ok(w.business('POST', '/v1/income', { kind: 'received', amount: '15000.00', currency: 'ILS', occurredOn: '2026-12-02' }));
    const verdict = async () => (await w.as(w.lina.auth)('GET', '/v1/summaries/verdict?from=2026-12-01&to=2026-12-31')).text();
    const mailed = async () => Promise.all([w.studio, w.lina.personalId].map(async (id) => readProfileFigures(w.h.store, (await w.h.store.organizations.getById(id))!, { from: '2026-12-01', to: '2026-12-31' }, DECEMBER, null, false)));
    const before = [await verdict(), await mailed()];
    expect(JSON.parse(before[0] as string).total.converted).toBe('15000.00');
    await w.pay();
    expect([await verdict(), await mailed()]).toEqual(before);
  });
});

describe('the planned transfer', () => {
  it('is met by it in both budgets, and stays out of both budgets’ totals', async () => {
    const w = await world();
    const budget = async (send: typeof w.you, lines: Loose[]) => (await w.ok(send('POST', '/v1/budgets', { fiscalYear: 2026, lines }))).budget.id as string;
    const planned = await budget(w.business, [{ direction: 'TRANSFER', transferProfileId: w.lina.personalId, currency: 'ILS', amounts: { '2026-12': '10000.00' } }]);
    const mine = await budget(w.you, [{ direction: 'OUT', currency: 'ILS', amounts: { '2026-12': '100.00' } }]);
    await w.pay({ amount: '6000.00' });
    await w.pay({ amount: '1500.00' });
    await w.pay({ amount: '50.00', currency: 'USD' });
    await w.pay({ occurredOn: '2026-11-30' });
    for (const [send, id] of [[w.business, planned], [w.you, mine]] as const) {
      const month = await w.ok(send('GET', `/v1/budgets/${id}/month/2026-12`));
      expect(month.lines.find((l: Loose) => l.group === 'transfers')).toMatchObject({ budgeted: '10000.00', actual: '7500.00', remaining: '2500.00', over: false });
      expect(month.notBudgeted).toEqual([]);
      for (const t of month.totals) expect([t.incomeBudgeted, t.incomeActual, t.expenseActual]).toEqual(['0.00', '0.00', '0.00']);
    }
  });
  it('a partner’s withdrawal is not the actual of someone else’s plan', async () => {
    const w = await world();
    const { budget } = await w.ok(w.business('POST', '/v1/budgets', { fiscalYear: 2026, lines: [{ direction: 'TRANSFER', transferProfileId: w.lina.personalId, currency: 'ILS', amounts: { '2026-12': '10000.00' } }] }));
    await w.pay({}, w.on(await coOwnerOf(w.h as never, w.studio)));
    expect((await w.ok(w.business('GET', `/v1/budgets/${budget.id}/month/2026-12`))).lines[0].actual).toBe('0.00');
  });
});

describe('income that may be the same money', () => {
  it('the answer names it, and nothing is changed', async () => {
    const w = await world();
    const received = async (occurredOn: string, amount = '10000.00', currency = 'ILS') => (await w.ok(w.you('POST', '/v1/income', { kind: 'received', amount, currency, occurredOn }))).id as string;
    const far = await received('2026-12-06');
    const three = await received('2026-12-07');
    const one = await received('2026-12-09');
    await received('2026-12-09', '9999.00');
    await received('2026-12-09', '10000.00', 'USD');
    const { withdrawal, similar } = await w.pay();
    expect(similar).toEqual([{ kind: 'received', id: one, occurredOn: '2026-12-09' }, { kind: 'received', id: three, occurredOn: '2026-12-07' }]);
    expect(similar.map((s: Loose) => s.id)).not.toContain(far);
    expect((await w.pay({ occurredOn: '2026-12-08' })).similar.map((s: Loose) => s.kind).sort()).toEqual(['own_withdrawal', 'received', 'received', 'received']);
    expect((await w.ok(w.you('GET', '/v1/profile-entries?kinds=received'))).items).toHaveLength(5);
    expect(await w.ok(w.you('GET', `${PATH}/${withdrawal.id}`))).toEqual(withdrawal);
  });
});

describe('a lapsed business', () => {
  it('takes no new withdrawal from either side, and what was recorded still reads', async () => {
    const w = await world();
    const { withdrawal } = await w.pay();
    const gated = accountantHarness({ store: w.h.store, ownWithdrawals: true, fxRates: RATES, billingGate: true });
    gated.setNow(DECEMBER);
    const body = { amount: '1.00', currency: 'ILS', businessId: w.studio };
    const post = async (profileId: string) => refusal(await gated.app.request(PATH, json(body, { ...w.lina.on(profileId), ...idem() })));
    expect([await post(w.studio), await post(w.lina.personalId)]).toEqual(['402 SUBSCRIPTION_LAPSED', '402 SUBSCRIPTION_LAPSED']);
    const list = await read(await gated.app.request(PATH, { headers: w.lina.on(w.studio) }));
    expect(list.items.map((r: Loose) => r.id)).toEqual([withdrawal.id]);
  });
});
