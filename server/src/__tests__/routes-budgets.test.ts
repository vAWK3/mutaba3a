import { describe, expect, it } from 'vitest';
import { CachedFxRates } from '../fx-rates.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, ADMIN, businessOf, idem, json, person, read, shared, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { coOwnerOf, memberAs } from './helpers/payroll.js';

/**
 * MUT-1515, 1516, 1517 (epic MUT-1513, ADR-743): budgets over the routes. The harness clock is 6 November 2026, so the
 * current financial year is 2026 and the current month 2026-11.
 */
type H = AccountantHarness;
const RATES = new CachedFxRates({ source: { latest: async () => ({ rateDate: '2026-11-05', perEur: { USD: 1, ILS: 4 } }) }, ttlMs: 60_000, now: () => T0 });
const YEAR = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);
const every = (amount: string) => Object.fromEntries(YEAR.map((m) => [m, amount]));

async function world(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = accountantHarness({ budget: true, accountantWrite: true, businessHome: true, fxRates: RATES, ...over });
  const owner = await person(h, { displayName: 'Rana' });
  const profileId = await businessOf(h, owner, 'Rana Studio');
  return { h, owner, profileId, ...api(h, owner, profileId) };
}
/** One person on one profile. */
function api(h: H, who: Person, profileId: string) {
  const on = who.on(profileId);
  const get = async (path: string, headers: Record<string, string> = {}): Promise<Loose> => read(await h.app.request(path, { headers: { ...on, ...headers } }));
  const send = (method: string, path: string, body?: unknown, version?: number) =>
    h.app.request(path, body === undefined ? { method, headers: { ...on, ...idem(), ...(version ? { 'if-match': String(version) } : {}) } } : json(body, { ...on, ...idem(), ...(version ? { 'if-match': String(version) } : {}) }, method));
  const category = async (name: string) => ((await get('/v1/expense-categories')).items as Loose[]).find((c) => c.name === name)!.id as string;
  const expense = async (occurredOn: string, amount: string, categoryId: string | null, currency = 'ILS') => {
    const res = await send('POST', '/v1/expenses', { occurredOn, amount, currency, categoryId, title: 'x' });
    if (res.status !== 201) throw new Error(await res.text());
  };
  const received = async (occurredOn: string, amount: string, currency = 'ILS', customerId?: string) => {
    const res = await send('POST', '/v1/income', { kind: 'received', amount, currency, occurredOn, ...(customerId ? { customerId } : {}) });
    if (res.status !== 201) throw new Error(await res.text());
  };
  const budget = async (lines: Loose[] = [], fiscalYear = 2026) => {
    const res = await send('POST', '/v1/budgets', { fiscalYear, lines });
    if (res.status !== 201) throw new Error(await res.text());
    return read(res);
  };
  return { get, send, category, expense, received, budget };
}
const reason = async (res: Response) => { const { error } = await read(res); return `${res.status} ${error.details?.reason ?? error.details?.limit ?? error.details?.action ?? error.code}`; };
const out = (categoryId: string | null, amounts: Record<string, string>, currency = 'ILS') => ({ direction: 'OUT', categoryId, currency, amounts });

describe('budgets: the switch, the years and the limits (MUT-1515)', () => {
  it('is 404 while BUDGET is off, and open to a person with the grant', async () => {
    const w = await world({ budget: false });
    expect((await w.send('GET', '/v1/budgets')).status).toBe(404);
    expect((await w.get('/v1/me')).user.features).not.toContain('budget');
    await w.h.app.request(`/admin/v1/users/${w.owner.userId}/features/budget`, { method: 'PUT', headers: ADMIN });
    expect((await w.send('GET', '/v1/budgets')).status).toBe(200);
    expect((await w.get('/v1/me')).user.features).toContain('budget');
  });

  it('offers this financial year and the next; one budget per year', async () => {
    const w = await world();
    expect(await w.get('/v1/budgets')).toMatchObject({ budgets: [], startMonth: 1, currentYear: 2026, years: [{ fiscalYear: 2026, allowed: true }, { fiscalYear: 2027, allowed: true }], canEdit: true, canApprove: true, baseCurrency: 'ILS' });
    const { budget } = await w.budget();
    expect(budget).toMatchObject({ fiscalYear: 2026, status: 'DRAFT', prepared: null, approved: null, version: 1 });
    expect(await reason(await w.send('POST', '/v1/budgets', { fiscalYear: 2026 }))).toBe('409 BUDGET_EXISTS');
    expect(await reason(await w.send('POST', '/v1/budgets', { fiscalYear: 2028 }))).toBe('422 BUDGET_YEAR');
  });

  it('Starter: 25 lines and this year only, then the upgrade answer', async () => {
    const w = await world({ store: new MemoryLedgerStore({ starterPlan: true }) });
    const list = await w.get('/v1/budgets');
    expect(list.years.map((y: Loose) => y.allowed)).toEqual([true, false]);
    expect(await reason(await w.send('POST', '/v1/budgets', { fiscalYear: list.currentYear + 1 }))).toBe('409 budgetYears');
    const month = list.years[0].months[11];
    const customers = [];
    for (let i = 0; i < 26; i += 1) customers.push((await read(await w.send('POST', '/v1/customers', { name: `C${i}` }))).id);
    const lines = customers.map((customerId) => ({ direction: 'IN', customerId, currency: 'ILS', amounts: { [month]: '10.00' } }));
    const refused = await w.send('POST', '/v1/budgets', { fiscalYear: list.currentYear, lines });
    expect((await read(refused)).error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'budgetLines', plan: 'starter', nextPlan: 'solo', cap: 25 } });
    expect((await w.budget(lines.slice(0, 25), list.currentYear)).lineLimit).toEqual({ used: 25, cap: 25 });
  });
});

describe('budgets: lines (MUT-1515)', () => {
  it('keeps each line’s currency, and refuses what makes no sense', async () => {
    const w = await world();
    const rent = await w.category('Office Rent');
    const { budget, lines } = await w.budget([out(rent, every('4200.00')), out(rent, { '2026-01': '310.00' }, 'USD')]);
    expect(lines).toMatchObject([{ currency: 'ILS', everyMonth: true, amounts: { '2026-01': '4200.00' }, canEdit: true }, { currency: 'USD', everyMonth: false, amounts: { '2026-01': '310.00' } }]);
    const add = async (line: Loose) => reason(await w.send('POST', `/v1/budgets/${budget.id}/lines`, { lines: [line] }));
    expect(await add(out(rent, every('1.00')))).toBe('409 BUDGET_LINE_EXISTS');
    expect(await add(out(null, { '2027-01': '1.00' }))).toBe('422 MONTH_OUTSIDE_YEAR');
    expect(await add(out(null, { '2026-01': '-1.00' }))).toMatch(/^422 AMOUNT_INVALID/);
    expect(await add(out(null, { '2026-01': '1.555' }))).toBe('422 AMOUNT_INVALID');
    expect(await add(out(null, {}))).toBe('422 BUDGET_LINE_EMPTY');
    expect(await add({ ...out(null, every('1.00')), direction: 'IN', categoryId: rent })).toBe('422 BUDGET_LINE_FIELD');
    expect(await add(out('00000000-0000-4000-8000-000000000001', every('1.00')))).toBe('422 NOT_FOUND');
  });

  it('a repeated add with the same key lands once', async () => {
    const w = await world();
    const { budget } = await w.budget();
    const headers = { ...w.owner.on(w.profileId), ...idem() };
    const body = { lines: [out(null, every('10.00'))] };
    const [a, b] = [await w.h.app.request(`/v1/budgets/${budget.id}/lines`, json(body, headers)), await w.h.app.request(`/v1/budgets/${budget.id}/lines`, json(body, headers))];
    expect([a.status, b.status]).toEqual([201, 201]);
    expect((await w.get(`/v1/budgets/${budget.id}`)).lines).toHaveLength(1);
  });

  it('on an approved budget a change starts this month; earlier months change only on purpose, and History keeps both', async () => {
    const w = await world();
    const { budget, lines } = await w.budget([out(null, every('1100.00'))]);
    const id = lines[0].id;
    expect((await w.send('POST', `/v1/budgets/${budget.id}/approve`, undefined, 1)).status).toBe(200);
    const changed = await read(await w.send('PATCH', `/v1/budget-lines/${id}`, { amounts: every('1300.00') }, 1));
    expect([changed.amounts['2026-10'], changed.amounts['2026-11'], changed.amounts['2026-12']]).toEqual(['1100.00', '1300.00', '1300.00']);
    expect(await reason(await w.send('PATCH', `/v1/budget-lines/${id}`, { amounts: every('1.00') }, 1))).toBe('409 VERSION_MISMATCH');
    expect(await reason(await w.send('PATCH', `/v1/budget-lines/${id}`, { currency: 'USD', amounts: every('300.00') }, 2))).toBe('422 BUDGET_CURRENCY_LOCKED');
    w.h.setNow(new Date(T0.getTime() + 60_000));
    const earlier = await read(await w.send('PATCH', `/v1/budget-lines/${id}`, { amounts: { ...every('1300.00'), '2026-10': '900.00' }, applyFrom: '2026-10' }, 2));
    expect([earlier.amounts['2026-09'], earlier.amounts['2026-10']]).toEqual(['1100.00', '900.00']);
    const { history } = await w.get(`/v1/budget-lines/${id}`);
    expect(history).toMatchObject([{ name: 'Rana', accountant: false, before: { '2026-10': '1100.00' }, after: { '2026-10': '900.00' } }, { after: { '2026-11': '1300.00', '2026-12': '1300.00' } }]);
  });

  it('removes from a draft for good, ends a line on an approved budget, and Undo brings either back', async () => {
    const w = await world();
    const rent = await w.category('Office Rent');
    const { budget, lines } = await w.budget([out(rent, every('10.00')), out(null, every('20.00'))]);
    const [a, b] = lines.map((l: Loose) => l.id);
    const shown = async () => (await w.get(`/v1/budgets/${budget.id}`)).lines.map((l: Loose) => [l.id, l.endedFrom]);
    expect(await read(await w.send('POST', '/v1/budget-lines/remove', { lineIds: [a] }))).toEqual({ lineIds: [a] });
    expect(await shown()).toEqual([[b, null]]);
    expect((await w.send('POST', '/v1/budget-lines/restore', { lineIds: [a] })).status).toBe(200);
    await w.send('POST', `/v1/budgets/${budget.id}/approve`, undefined, 1);
    await w.send('POST', '/v1/budget-lines/remove', { lineIds: [a] });
    expect(await shown()).toEqual([[a, '2026-11'], [b, null]]);
    const lineIn = async (month: string) => (await w.get(`/v1/budgets/${budget.id}/month/${month}`)).lines.map((l: Loose) => l.lineId);
    expect([await lineIn('2026-10'), await lineIn('2026-11')]).toEqual([[a, b], [b]]);
    expect(await reason(await w.send('DELETE', `/v1/budgets/${budget.id}`))).toBe('409 BUDGET_APPROVED');
  });
});

describe('budgets: who may (MUT-1515)', () => {
  it('an accountant with a writing grant prepares a draft, the owner is told once and approves', async () => {
    const w = await world();
    const accountant = await shared(w.h, w.owner, w.profileId, await person(w.h, { displayName: 'Samer' }));
    const books = api(w.h, accountant, w.profileId);
    const { budget, lines } = await books.budget([out(null, every('10.00'))]);
    expect(budget.prepared).toMatchObject({ name: 'Samer', accountant: true });
    expect(lines[0].office).toMatchObject({ action: 'added', name: 'Samer' });
    expect((await books.get('/v1/budgets')).canApprove).toBe(false);
    expect(await reason(await books.send('POST', `/v1/budgets/${budget.id}/approve`, undefined, 1))).toBe('403 budgets.approve');
    expect(await reason(await books.send('PUT', '/v1/profile/fiscal-year', { startMonth: 4 }))).toBe('403 profile.fiscal_year');
    await books.send('POST', `/v1/budgets/${budget.id}/lines`, { lines: [out(null, every('1.00'), 'USD')] });
    const bell = async () => ((await w.get('/v1/me/notifications')).items as Loose[]).filter((i) => i.reminderKind === 'budget_ready');
    expect(await bell()).toMatchObject([{ subject: 'Samer', profileId: w.profileId, target: { type: 'budget', profileId: w.profileId } }]);
    expect((await w.send('POST', `/v1/budgets/${budget.id}/approve`, undefined, 1)).status).toBe(200);
    expect(await bell()).toEqual([]);
  });

  it('a reading accountant only reads', async () => {
    const w = await world({ accountantWrite: false });
    const accountant = await shared(w.h, w.owner, w.profileId);
    const { budget } = await w.budget([out(null, every('10.00'))]);
    const books = api(w.h, accountant, w.profileId);
    expect((await books.get(`/v1/budgets/${budget.id}`)).lines[0].canEdit).toBe(false);
    expect((await books.get('/v1/budgets')).canEdit).toBe(false);
    expect((await books.send('POST', `/v1/budgets/${budget.id}/lines`, { lines: [out(null, every('1.00'), 'USD')] })).status).toBe(403);
  });

  it('a co-owner approves; a bookkeeper prepares; a submitter sees nothing', async () => {
    const w = await world({ ownerInvites: true });
    const bookkeeper = await memberAs(w.h as never, w.profileId, 'BOOKKEEPER');
    const { budget } = await api(w.h, bookkeeper, w.profileId).budget();
    expect(budget.prepared).toMatchObject({ accountant: false });
    expect(await reason(await api(w.h, bookkeeper, w.profileId).send('POST', `/v1/budgets/${budget.id}/approve`, undefined, 1))).toBe('403 budgets.approve');
    const submitter = await memberAs(w.h as never, w.profileId, 'SUBMITTER');
    expect((await api(w.h, submitter, w.profileId).send('GET', '/v1/budgets')).status).toBe(403);
    const partner = await coOwnerOf(w.h as never, w.profileId);
    expect((await api(w.h, partner, w.profileId).send('POST', `/v1/budgets/${budget.id}/approve`, undefined, 1)).status).toBe(200);
  });
});

describe('budgets: transfers between a person’s profiles (MUT-1515)', () => {
  it('shows on both, counts on neither, changes from either side', async () => {
    const w = await world();
    const home = api(w.h, w.owner, w.owner.personalId);
    const { budget, lines } = await w.budget([{ direction: 'TRANSFER', transferProfileId: w.owner.personalId, currency: 'ILS', amounts: every('9000.00') }]);
    expect(lines[0].transfer).toEqual({ side: 'to', profileId: w.owner.personalId, profileName: 'Personal' });
    const mine = await home.budget();
    expect(mine.lines).toMatchObject([{ id: lines[0].id, transfer: { side: 'from', profileName: 'Rana Studio' }, canEdit: true }]);
    expect(mine.lineLimit.used).toBe(0);
    for (const [who, id] of [[w, budget.id], [home, mine.budget.id]] as const) {
      const month = await who.get(`/v1/budgets/${id}/month/2026-11`);
      expect(month.lines).toMatchObject([{ group: 'transfers', budgeted: '9000.00', actual: null, over: false }]);
      expect(month.totals).toEqual([]);
    }
    expect((await home.send('PATCH', `/v1/budget-lines/${lines[0].id}`, { amounts: every('8000.00') }, 1)).status).toBe(200);
    expect((await w.get(`/v1/budgets/${budget.id}`)).lines[0].amounts['2026-11']).toBe('8000.00');
  });

  it('goes only to a profile the person made, and never names it to anyone else', async () => {
    const w = await world();
    const stranger = await person(w.h);
    const to = (transferProfileId: string) => ({ direction: 'TRANSFER', transferProfileId, currency: 'ILS', amounts: every('1.00') });
    for (const id of [stranger.personalId, w.profileId]) expect(await reason(await w.send('POST', '/v1/budgets', { fiscalYear: 2026, lines: [to(id)] }))).toBe('422 TRANSFER_PROFILE_NOT_OWNED');
    const { budget, lines } = await w.budget([to(w.owner.personalId)]);
    const accountant = await shared(w.h, w.owner, w.profileId);
    const books = api(w.h, accountant, w.profileId);
    expect((await books.get(`/v1/budgets/${budget.id}`)).lines[0]).toMatchObject({ transfer: { side: 'to', profileId: null, profileName: null }, canEdit: false });
    expect(await reason(await books.send('POST', '/v1/budget-lines/remove', { lineIds: [lines[0].id] }))).toBe('403 budgets.transfer');
    expect(await reason(await books.send('POST', `/v1/budgets/${budget.id}/lines`, { lines: [to(accountant.personalId)] }))).toBe('422 TRANSFER_PROFILE_NOT_OWNED');
  });
});

describe('budgets: the financial year (MUT-1515)', () => {
  it('moves a draft by calendar month and says which year today is in', async () => {
    const w = await world();
    const { budget } = await w.budget([out(null, { '2026-02': '5.00', '2026-11': '7.00' })]);
    expect(await read(await w.send('PUT', '/v1/profile/fiscal-year', { startMonth: 4 }))).toEqual({ startMonth: 4 });
    expect(await w.get('/v1/budgets')).toMatchObject({ startMonth: 4, currentYear: 2026 });
    const moved = await w.get(`/v1/budgets/${budget.id}`);
    expect(moved.budget.months[0]).toBe('2026-04');
    expect(moved.lines[0].amounts).toEqual({ '2026-11': '7.00', '2027-02': '5.00' });
    expect((await w.send('PUT', '/v1/profile/fiscal-year', { startMonth: 13 })).status).toBe(422);
  });
});

describe('budgets: a month against what happened (MUT-1517)', () => {
  it('matches the expense summary to the agora, per currency, and converts with the rate’s source and day', async () => {
    const w = await world();
    const [rent, ads, fuel] = [await w.category('Office Rent'), await w.category('Marketing & Ads'), await w.category('Travel & Transport')];
    await w.expense('2026-11-02', '4200.00', rent);
    await w.expense('2026-11-03', '1820.55', ads);
    await w.expense('2026-11-04', '99.45', fuel);
    await w.expense('2026-11-04', '20.00', ads, 'USD');
    await w.expense('2026-10-31', '777.00', ads);
    await w.received('2026-11-05', '3500.00');
    const { budget, lines } = await w.budget([out(rent, every('4200.00')), out(ads, every('1500.00')), out(ads, every('50.00'), 'USD'), { direction: 'IN', currency: 'ILS', amounts: every('5000.00') }]);
    const month = await w.get(`/v1/budgets/${budget.id}/month/2026-11`);
    expect(month).toMatchObject({ started: true, rates: { date: '2026-11-05', source: 'ECB', stale: false } });
    const byId = new Map(month.lines.map((l: Loose) => [l.lineId, l]));
    expect(lines.map((l: Loose) => byId.get(l.id))).toMatchObject([
      { group: 'everyMonth', actual: '4200.00', remaining: '0.00', over: false },
      { actual: '1820.55', remaining: '-320.55', over: true },
      { actual: '20.00', remaining: '30.00', over: false },
      { group: 'income', actual: '3500.00', remaining: '1500.00', over: false },
    ]);
    expect(month.notBudgeted).toEqual([{ direction: 'OUT', currency: 'ILS', categoryId: fuel, customerId: null, total: '99.45', count: 1 }]);
    expect(month.totals).toEqual([
      { currency: 'ILS', incomeBudgeted: '5000.00', incomeActual: '3500.00', expenseBudgeted: '5700.00', expenseActual: '6020.55', expenseRemaining: '-320.55', leftOver: '-700.00' },
      { currency: 'USD', incomeBudgeted: '0.00', incomeActual: '0.00', expenseBudgeted: '50.00', expenseActual: '20.00', expenseRemaining: '30.00', leftOver: '-50.00' },
    ]);
    // 1 USD = 4 ILS in the harness's rates.
    expect(month.base).toMatchObject({ currency: 'ILS', expenseBudgeted: '5900.00', expenseActual: '6100.55' });
    const summary = await w.get('/v1/summaries/expenses?from=2026-11-01&to=2026-11-30');
    expect(summary.currencies.find((b: Loose) => b.currency === 'ILS').total).toBe('6120.00'); // 6020.55 + 99.45
  });

  it('says a month ahead hasn’t started, and has no converted total without rates', async () => {
    const w = await world({ fxRates: null });
    const { budget } = await w.budget([out(null, every('1.00'), 'USD')]);
    expect(await w.get(`/v1/budgets/${budget.id}/month/2026-12`)).toMatchObject({ started: false, base: null, rates: null, totals: [{ currency: 'USD' }] });
    expect(await reason(await w.send('GET', `/v1/budgets/${budget.id}/month/2027-01`))).toBe('422 MONTH_OUTSIDE_YEAR');
  });

  it('the Expenses glimpse shows an approved budget only', async () => {
    const w = await world();
    const ads = await w.category('Marketing & Ads');
    await w.expense('2026-11-03', '1820.00', ads);
    const { budget } = await w.budget([out(ads, every('1500.00'))]);
    expect(await w.get('/v1/budgets/glimpse?month=2026-11')).toEqual({ budgetId: null, categories: [] });
    await w.send('POST', `/v1/budgets/${budget.id}/approve`, undefined, 1);
    expect(await w.get('/v1/budgets/glimpse?month=2026-11')).toEqual({ budgetId: budget.id, categories: [{ categoryId: ads, currency: 'ILS', budgeted: '1500.00', actual: '1820.00', remaining: '-320.00', over: true }] });
    await w.send('POST', `/v1/budgets/${budget.id}/unapprove`, undefined, 2);
    expect((await w.get('/v1/budgets/glimpse?month=2026-11')).budgetId).toBeNull();
  });
});

describe('budgets: suggestions and questions (MUT-1516)', () => {
  it('suggests from the profile’s own months, each in its currency, and stores nothing', async () => {
    const w = await world();
    const [rent, soft] = [await w.category('Office Rent'), await w.category('Software & Subscriptions')];
    for (const m of ['2026-08', '2026-09', '2026-10']) {
      await w.expense(`${m}-01`, '4200.00', rent);
      await w.expense(`${m}-02`, '310.00', soft, 'USD');
      await w.received(`${m}-20`, '12000.00');
    }
    const r = await w.get('/v1/budgets/suggestions?year=2027');
    expect(r).toMatchObject({ history: 'rich', monthsUsed: 3 });
    expect(r.suggestions.map((s: Loose) => [s.direction, s.categoryId, s.currency, s.amounts['2027-05']])).toEqual([['OUT', rent, 'ILS', '4200.00'], ['OUT', soft, 'USD', '310.00'], ['IN', null, 'ILS', '12000.00']]);
    expect((await w.get('/v1/budgets')).budgets).toEqual([]);
  });

  it('asks a business by its category groups and a person by the personal sets, in the asked language', async () => {
    const w = await world();
    const business = await w.get('/v1/budgets/question-sets', { 'accept-language': 'ar' });
    expect(business.sets.map((s: Loose) => s.key)).toEqual(['workplace', 'workers', 'vehicles', 'tech', 'fees', 'marketing', 'income']);
    expect(business.sets[0]).toMatchObject({ name: 'مكان العمل', open: true });
    const personal = await api(w.h, w.owner, w.owner.personalId).get('/v1/budgets/question-sets', { 'accept-language': 'he' });
    expect(personal.sets.map((s: Loose) => s.name)).toEqual(['בית ומגורים', 'תחבורה', 'משפחה ופנאי', 'הכנסה צפויה']);
    expect((await w.get('/v1/budgets/suggestions?year=2026')).history).toBe('none');
  });
});
