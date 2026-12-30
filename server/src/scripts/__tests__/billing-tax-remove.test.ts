import { describe, expect, it } from 'vitest';
import { WITH_ZZ } from '../../billing/jurisdictions/__tests__/fake-layer.js';
import { fakeStripe, type SeenRequest } from '../../billing/stripe/__tests__/fake-http.js';
import { main } from '../billing-tax-remove.js';

/** MUT-2740: takes our rate off subscriptions sold with it, in countries whose tax is off. Stripe is a fake; no key is real. */
const IL = { id: 'txr_il', object: 'tax_rate', inclusive: false, country: 'IL', percentage: 18, metadata: { mtb3a_vat: 'IL' } };
const ZZ = { id: 'txr_zz', object: 'tax_rate', inclusive: false, country: 'ZZ', percentage: 7.5, metadata: { mtb3a_gst: 'ZZ' } };
const HAND = { id: 'txr_hand', object: 'tax_rate', inclusive: false, country: 'IL', percentage: 18, metadata: {} };
const RENEWS = Date.parse('2027-01-14T10:00:00Z') / 1000;

interface Sub { id: string; status: string; rates: (typeof IL | typeof ZZ | typeof HAND)[]; auto?: boolean; schedule?: string; pending?: boolean; ends?: boolean; defaults?: (typeof IL)[] }
const ALL = [IL, ZZ, HAND];

/** Holds subscriptions and schedules as Stripe does, and changes them as asked. */
function account(subs: Sub[], schedules: Record<string, ReturnType<typeof scheduled>> = {}, refuse: (r: SeenRequest) => boolean = () => false) {
  const view = (s: Sub, expand = false) => ({
    id: s.id, object: 'subscription', status: s.status, customer: 'cus_x', automatic_tax: { enabled: s.auto === true }, schedule: s.schedule ? (expand ? schedules[s.schedule] : s.schedule) : null, default_tax_rates: s.defaults ?? [], cancel_at_period_end: s.ends === true,
    pending_update: s.pending ? { expires_at: 1 } : null, items: { object: 'list', data: [{ id: `si_${s.id}`, current_period_end: RENEWS, price: { id: 'price_x', lookup_key: 'solo_list_monthly_ils' }, tax_rates: s.rates }] },
  });
  const ratesIn = (form: URLSearchParams, at: string) => ALL.filter((r) => [...form].some(([k, v]) => k.startsWith(`${at}[tax_rates][`) && v === r.id));
  const http = fakeStripe((r) => {
    if (refuse(r)) return { status: 400, body: { error: { type: 'invalid_request_error', code: 'no', message: 'person@example.test' } } };
    const id = r.path.split('/')[3];
    if (r.path === '/v1/subscriptions') return { status: 200, body: { object: 'list', has_more: false, data: subs.map((s) => view(s, r.query.getAll('expand[0]').includes('data.schedule'))) } };
    if (r.path.startsWith('/v1/subscriptions/')) {
      const s = subs.find((x) => x.id === id)!;
      if (r.method === 'POST') {
        if (r.form.has('items[0][id]')) s.rates = ratesIn(r.form, 'items[0]');
        if (r.form.has('default_tax_rates')) s.defaults = [];
      }
      return { status: 200, body: view(s) };
    }
    const sch = schedules[id!]!;
    if (r.method === 'POST') {
      const s = subs.find((x) => x.schedule === id)!;
      s.rates = ratesIn(r.form, 'phases[0][items][0]');
      const kept = sch.phases.filter((p) => p.start_date >= sch.current_phase.start_date);
      sch.phases = kept.map((p, i) => ({ ...p, items: [{ ...p.items[0]!, tax_rates: ratesIn(r.form, `phases[${i}][items][0]`) }] }));
    }
    return { status: 200, body: sch };
  });
  const lines: string[] = [];
  type Options = { key?: string | undefined; on?: string | undefined; server?: string[] | null | 'old' };
  const asked: string[] = [];
  /** The server's public GET /v1/plans: the countries it adds tax for; null can't be reached; 'old' doesn't say. */
  const fetchPlans = (server: Options['server']) => (async (url: string) => {
    asked.push(url);
    if (server === null) throw new Error('down');
    return new Response(JSON.stringify({ plans: [], ...(server === 'old' ? {} : { vatRates: server!.map((country) => ({ country, percent: 1 })) }) }));
  }) as unknown as typeof globalThis.fetch;
  const run = (argv: string[] = [], o: Options = {}) => {
    const on = 'on' in o ? o.on : '';
    return main(['--api=https://api.example.test', ...argv], { key: 'key' in o ? o.key : 'rk_test_x', jurisdictions: on, layers: WITH_ZZ, httpClient: http.httpClient, fetch: fetchPlans('server' in o ? o.server : on === 'IL' ? ['IL'] : []), print: (l) => lines.push(l) });
  };
  const listOf = (): string => /--yes --list=([0-9a-f]{12})/.exec(lines.join('\n'))![1]!;
  /** What the runbook says: the dry run, somebody reads it, then --yes with what it printed. */
  const reviewed = async (o: Options = {}) => {
    const code = await run([], o);
    const list = /--list=([0-9a-f]{12})/.exec(lines.at(-1) ?? '')?.[1];
    return list === undefined ? code : run(['--yes', `--list=${list}`], o);
  };
  return { asked, listOf, reviewed, subs, schedules, run, lines, seen: http.seen, writes: () => http.seen.filter((r) => r.method !== 'GET') };
}
const phase = (start: number, end: number, price: string, rates: unknown[], over: object = {}) => ({
  start_date: start, end_date: end, currency: 'ils', add_invoice_items: [], application_fee_percent: null, billing_cycle_anchor: null, billing_thresholds: null, collection_method: null, default_payment_method: null, default_tax_rates: [],
  description: null, discounts: [{ discount: 'di_1', coupon: null, promotion_code: null }], invoice_settings: null, metadata: { mutaba3a_plan: price }, on_behalf_of: null, proration_behavior: 'none', transfer_data: null, trial_end: null, automatic_tax: { enabled: false },
  items: [{ price, plan: price, quantity: 1, metadata: {}, billing_thresholds: null, discounts: [], tax_rates: rates }], ...over,
});
const scheduled = (over: object = {}) => ({
  id: 'sch_1', object: 'subscription_schedule', status: 'active', current_phase: { start_date: 200, end_date: 300 },
  phases: [phase(100, 200, 'old', [IL]), phase(200, 300, 'business', [IL]), phase(300, 400, 'solo', [IL], over)],
});

describe('npm run billing:tax-remove', () => {
  it('by default only counts and lists: id, rate, country, next renewal', async () => {
    const a = account([{ id: 'sub_1', status: 'active', rates: [IL] }, { id: 'sub_2', status: 'active', rates: [] }, { id: 'sub_3', status: 'trialing', rates: [IL], ends: true }]);
    expect(await a.run()).toBe(0);
    expect(a.writes()).toEqual([]);
    const text = a.lines.join('\n');
    expect(text).toMatch(/2 subscription\(s\)/);
    expect(a.lines.find((l) => l.includes('sub_1'))).toMatch(/txr_il.*18%.*IL.*renews 2027-01-14/);
    expect(a.lines.find((l) => l.includes('sub_3'))).toMatch(/ends 2027-01-14/);
    expect(text).not.toMatch(/sub_2|@|cus_/);
    expect(a.seen.map((r) => r.path)).toEqual(['/v1/subscriptions']);
    expect(a.asked).toEqual(['https://api.example.test/v1/plans']);
  });

  it('--yes takes the rate off the next charges: no proration, no invoice, and other rates stay', async () => {
    const a = account([{ id: 'sub_1', status: 'active', rates: [IL, HAND] }, { id: 'sub_2', status: 'past_due', rates: [IL] }]);
    expect(await a.reviewed()).toBe(0);
    expect(a.writes().map((r) => Object.fromEntries(r.form))).toEqual([
      { 'items[0][id]': 'si_sub_1', 'items[0][tax_rates][0]': 'txr_hand', proration_behavior: 'none' },
      { 'items[0][id]': 'si_sub_2', 'items[0][tax_rates]': '', proration_behavior: 'none' },
    ]);
    expect(a.writes().every((r) => r.path.startsWith('/v1/subscriptions/'))).toBe(true);
    expect(a.subs.map((s) => s.rates.map((r) => r.id))).toEqual([['txr_hand'], []]);
  });

  it('run again, it finds nothing and changes nothing', async () => {
    const a = account([{ id: 'sub_1', status: 'active', rates: [IL] }]);
    await a.reviewed();
    const before = a.writes().length;
    expect(await a.reviewed()).toBe(0);
    expect(a.writes()).toHaveLength(before);
    expect(a.lines.at(-1)).toMatch(/nothing to remove/i);
  });

  it('leaves alone a country that is on, a rate made by hand, and one that will not charge again', async () => {
    const a = account([{ id: 'sub_il', status: 'active', rates: [IL] }, { id: 'sub_zz', status: 'active', rates: [ZZ] }, { id: 'sub_hand', status: 'active', rates: [HAND] }, { id: 'sub_gone', status: 'canceled', rates: [ZZ] }]);
    expect(await a.reviewed({ on: 'IL' })).toBe(0);
    expect(a.writes().map((r) => r.path)).toEqual(['/v1/subscriptions/sub_zz']);
    expect(a.lines.join('\n')).toMatch(/switched on, left alone: IL/i);
  });

  it('a downgrade already scheduled loses it too, in the days left and after, with everything else kept', async () => {
    const a = account([{ id: 'sub_1', status: 'active', rates: [IL], schedule: 'sch_1' }], { sch_1: scheduled() });
    expect(await a.reviewed()).toBe(0);
    const [write, ...more] = a.writes();
    expect(more).toEqual([]);
    expect(write!.path).toBe('/v1/subscription_schedules/sch_1');
    expect(Object.fromEntries(write!.form)).toEqual({
      proration_behavior: 'none',
      ...Object.fromEntries([[0, 'business', '200', '300'], [1, 'solo', '300', '400']].flatMap(([i, price, from, to]) => [
        [`phases[${i}][items][0][price]`, price], [`phases[${i}][items][0][quantity]`, '1'], [`phases[${i}][items][0][tax_rates]`, ''],
        [`phases[${i}][start_date]`, from], [`phases[${i}][end_date]`, to], [`phases[${i}][proration_behavior]`, 'none'], [`phases[${i}][automatic_tax][enabled]`, 'false'],
        [`phases[${i}][discounts][0][discount]`, 'di_1'], [`phases[${i}][metadata][mutaba3a_plan]`, price],
      ])),
    });
  });

  it.each([
    ['a schedule with something this script would lose', { schedule: 'sch_1' }, { add_invoice_items: [{ price: 'fee', quantity: 1 }] }],
    ['a change of plan still waiting for its payment', { pending: true }, {}],
  ])('%s is left and named, the rest are done, and it exits 1', async (_, over, phaseOver) => {
    const a = account([{ id: 'sub_odd', status: 'active', rates: [IL], ...over }, { id: 'sub_2', status: 'active', rates: [IL] }], { sch_1: scheduled(phaseOver) });
    expect(await a.reviewed()).toBe(1);
    expect(a.writes().map((r) => r.path)).toEqual(['/v1/subscriptions/sub_2']);
    expect(a.lines.find((l) => l.startsWith('LEFT'))).toMatch(/sub_odd/);
  });

  it('one that Stripe refuses is named without Stripe’s words, and the rest are done', async () => {
    const a = account([{ id: 'sub_1', status: 'active', rates: [IL] }, { id: 'sub_2', status: 'active', rates: [IL] }], {}, (r) => r.method === 'POST' && r.path.endsWith('sub_1'));
    expect(await a.reviewed()).toBe(1);
    expect(a.lines.find((l) => l.startsWith('LEFT'))).toMatch(/sub_1/);
    expect(a.lines.join('\n')).not.toContain('@');
    expect(a.subs[1]!.rates).toEqual([]);
  });

  it('a rate only in a later part of a schedule is listed with its day, and taken off', async () => {
    const schedule = scheduled();
    schedule.phases[1] = phase(200, 300, 'business', []);
    const a = account([{ id: 'sub_1', status: 'active', rates: [], schedule: 'sch_1' }], { sch_1: schedule });
    expect(await a.run()).toBe(0);
    expect(a.lines.find((l) => l.includes('sub_1'))).toMatch(/txr_il 18% IL from 1970-01-01/);
    expect(await a.run(['--yes', `--list=${a.listOf()}`])).toBe(0);
    expect(a.schedules.sch_1!.phases.map((p) => [p.start_date, p.items[0]!.tax_rates])).toEqual([[200, []], [300, []]]);
    expect(await a.run()).toBe(0);
    expect(a.lines.at(-1)).toMatch(/nothing to remove/i);
  });

  it('a rate only in a part that is over is not listed', async () => {
    const schedule = scheduled();
    schedule.phases = [schedule.phases[0]!, phase(200, 300, 'business', []), phase(300, 400, 'solo', [])];
    const a = account([{ id: 'sub_1', status: 'active', rates: [], schedule: 'sch_1' }], { sch_1: schedule });
    expect(await a.run()).toBe(0);
    expect(a.lines.at(-1)).toMatch(/nothing to remove/i);
  });

  it('a schedule that still shows the rate after the change is LEFT, not removed', async () => {
    const stuck = scheduled();
    const a = account([{ id: 'sub_1', status: 'active', rates: [IL], schedule: 'sch_1' }], { sch_1: stuck });
    const phases = stuck.phases;
    Object.defineProperty(stuck, 'phases', { get: () => phases, set: () => undefined, enumerable: true });
    expect(await a.reviewed()).toBe(1);
    expect(a.lines.find((l) => l.startsWith('LEFT'))).toMatch(/sub_1.*still shows the rate/);
  });

  it('a rate set on the whole subscription is taken off too', async () => {
    const a = account([{ id: 'sub_1', status: 'active', rates: [], defaults: [IL] }]);
    expect(await a.reviewed()).toBe(0);
    expect(a.writes().map((r) => Object.fromEntries(r.form))).toEqual([{ default_tax_rates: '', proration_behavior: 'none' }]);
  });

  it('--yes changes nothing when the list isn’t the one that was read', async () => {
    const a = account([{ id: 'sub_1', status: 'active', rates: [IL] }]);
    await a.run();
    const list = a.listOf();
    a.subs.push({ id: 'sub_2', status: 'active', rates: [IL] });
    expect(await a.run(['--yes', `--list=${list}`])).toBe(2);
    expect(a.lines.at(-1)).toMatch(/not the list that was read/);
    a.subs.shift();
    expect(await a.run(['--yes', `--list=${list}`])).toBe(2);
    expect(a.writes()).toEqual([]);
  });

  it('the list is the same whatever order Stripe gives it in', async () => {
    const [one, two] = [{ id: 'sub_1', status: 'active', rates: [IL] }, { id: 'sub_2', status: 'active', rates: [IL] }];
    const [a, b] = [account([one, two]), account([two, one])];
    await a.run();
    await b.run();
    expect(a.listOf()).toBe(b.listOf());
  });

  it.each([
    ['adds tax for a country the setting leaves out', { server: ['IL'] }, /server adds tax for IL.*none/],
    ['adds none where the setting names one', { on: 'IL', server: [] }, /server adds tax for none.*IL/],
    ['is older than this change', { server: 'old' as const }, /doesn’t say/],
    ['can’t be reached', { server: null }, /couldn’t be asked/],
  ])('asks Stripe nothing when the server %s', async (_, o, said) => {
    const a = account([{ id: 'sub_1', status: 'active', rates: [IL] }]);
    expect(await a.run([], o)).toBe(2);
    expect(a.lines.at(-1)).toMatch(said);
    expect(a.seen).toEqual([]);
  });

  it('says how many still have Stripe’s automatic tax on, and doesn’t change them', async () => {
    const a = account([{ id: 'sub_auto', status: 'active', rates: [], auto: true }]);
    expect(await a.reviewed()).toBe(0);
    expect(a.writes()).toEqual([]);
    expect(a.lines.join('\n')).toMatch(/1 subscription\(s\) with Stripe’s automatic tax on.*sub_auto/);
  });

  it.each([
    ['no key', [], { key: undefined }],
    ['a live key without --live', [], { key: 'rk_live_x' }],
    ['the setting not given: it can’t know which countries are on', [], { on: undefined }],
    ['a setting it can’t read', [], { on: 'Israel' }],
    ['--yes without the list that was read', ['--yes'], {}],
    ['no server to compare the setting with', ['--api='], {}],
    ['a word it doesn’t know', ['--apply'], {}],
  ])('asks Stripe nothing with %s', async (_, argv, o) => {
    const a = account([{ id: 'sub_1', status: 'active', rates: [IL] }]);
    expect(await a.run(argv, o)).toBe(2);
    expect(a.seen).toEqual([]);
  });

  it('exits 2 when Stripe refuses the list', async () => {
    expect(await account([], {}, () => true).run()).toBe(2);
  });
});
