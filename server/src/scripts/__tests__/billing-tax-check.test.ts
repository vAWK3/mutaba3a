import { describe, expect, it } from 'vitest';
import { WITH_ZZ } from '../../billing/jurisdictions/__tests__/fake-layer.js';
import { BILLING_TAX_LAYERS } from '../../billing/jurisdictions/index.js';
import { fakeStripe } from '../../billing/stripe/__tests__/fake-http.js';
import { currentTerms, main, taxCheck, type TaxCheckFacts } from '../billing-tax-check.js';

/** MUT-2740 (criterion 6): what is missing before a country's tax can be switched on. Stripe is a fake; no key is real. */
const IL = BILLING_TAX_LAYERS[0]!;
const RATE = { id: 'txr_il', active: true, inclusive: false, country: 'IL', percentage: 18, metadata: { mtb3a_vat: 'IL' } };
const READY: TaxCheckFacts = {
  rates: [RATE],
  subscriptions: [{ id: 'sub_1', country: 'IL', taxRateIds: ['txr_il'] }, { id: 'sub_2', country: 'JO', taxRateIds: [] }],
  engineAccounts: ['IL', 'GB', null],
  terms: [{ locale: 'en', text: 'Where VAT applies, we add it on top and show it.' }, { locale: 'ar', text: 'وحيث تنطبق، نضيفها إلى السعر ونُظهرها' }],
};
const missing = (facts: Partial<TaxCheckFacts>) => taxCheck(IL, { ...READY, ...facts }).filter((r) => r.state === 'missing').map((r) => r.what);

describe('taxCheck', () => {
  it('a ready country misses nothing, and still asks what only a person knows', () => {
    expect(missing({})).toEqual([]);
    const asked = taxCheck(IL, READY).filter((r) => r.state === 'ask').map((r) => r.what);
    expect(asked).toHaveLength(2);
    expect(asked[0]).toMatch(/^1 billing account/);
    expect(asked[1]).toMatch(/registration number/);
  });
  it('no rate in Stripe, or one at another percent', () => {
    expect(missing({ rates: [{ ...RATE, percentage: 17 }], subscriptions: [] })).toEqual([expect.stringMatching(/no 18% IL rate/)]);
  });
  it('terms that do not say VAT is added, by language', () => {
    expect(missing({ terms: [READY.terms[0]!, { locale: 'ar', text: 'الأسعار' }] })).toEqual([expect.stringMatching(/terms do not say VAT is added on top \(ar\)/)]);
  });
  it('subscriptions there without it, by id', () => {
    expect(missing({ subscriptions: [{ id: 'sub_9', country: 'IL', taxRateIds: [] }, { id: 'sub_8', country: 'JO', taxRateIds: [] }] })).toEqual([expect.stringMatching(/^1 subscription\(s\) in IL .*sub_9$/)]);
  });
});

describe('npm run billing:tax-check', () => {
  const list = (data: unknown[]) => ({ status: 200, body: { object: 'list', data, has_more: false } });
  const sub = (id: string, status: string, key: string, country: string, rates: string[] = []) => ({ id, status, customer: { id: `cus_${id}`, address: { country } }, items: { data: [{ price: { lookup_key: key }, tax_rates: rates.map((r) => ({ id: r })) }] } });
  function run(argv: string[], o: { key?: string; status?: number } = {}) {
    const http = fakeStripe((r) => {
      if (o.status) return { status: o.status, body: { error: { type: 'invalid_request_error', message: 'no' } } };
      if (r.path === '/v1/tax_rates') return list([RATE]);
      if (r.path === '/v1/subscriptions') return list([sub('sub_old', 'active', 'solo_list_monthly_ils', 'IL'), sub('sub_gone', 'canceled', 'solo_list_monthly_ils', 'IL'), sub('sub_legacy', 'active', 'freelancer_list_monthly_ils', 'IL'), sub('sub_new', 'active', 'firm_list_yearly_ils', 'IL', ['txr_il'])]);
      return list([{ id: 'cus_a', metadata: { barmajiyat_account: 'a1' }, address: { country: 'IL' } }, { id: 'cus_b', metadata: {}, address: { country: 'IL' } }]);
    });
    const lines: string[] = [];
    const done = main(argv, { key: 'key' in o ? o.key : 'rk_test_x', layers: WITH_ZZ, httpClient: http.httpClient, terms: () => READY.terms, print: (l) => lines.push(l) });
    return done.then((code) => ({ code, lines, seen: http.seen }));
  }

  it('lists what is missing, reading only', async () => {
    const { code, lines, seen } = await run(['il']);
    expect(code).toBe(1);
    expect(lines.filter((l) => l.startsWith('MISSING'))).toEqual([expect.stringMatching(/1 subscription\(s\).*: sub_old$/)]);
    expect(lines.find((l) => l.includes('billing engine'))).toMatch(/1 billing account/);
    expect(seen.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /v1/tax_rates', 'GET /v1/subscriptions', 'GET /v1/customers']);
  });
  it('works for a second country', async () => {
    const { code, lines } = await run(['ZZ']);
    expect(code).toBe(1);
    expect(lines.filter((l) => l.startsWith('MISSING'))).toEqual([expect.stringMatching(/no 7.5% ZZ rate/)]);
  });
  it('a country with no layer is missing it, and Stripe is not asked', async () => {
    const { code, lines, seen } = await run(['JO']);
    expect([code, seen.length]).toEqual([1, 0]);
    expect(lines[0]).toMatch(/JO has no billing tax layer/);
  });
  it.each([[[], undefined], [['IL'], { key: undefined }], [['IL'], { key: 'rk_live_x' }]])('asks Stripe nothing with %j %j', async (argv, o) => {
    const { code, seen } = await run(argv as string[], o as { key?: string });
    expect([code, seen.length]).toEqual([2, 0]);
  });
  it('says when Stripe refuses', async () => expect((await run(['IL'], { status: 403 })).code).toBe(2));
  it('the terms of this checkout say it, in every language', () => {
    expect(currentTerms().map((t) => t.locale)).toEqual(['en', 'ar']);
    expect(missing({ terms: currentTerms() })).toEqual([]);
  });
});
