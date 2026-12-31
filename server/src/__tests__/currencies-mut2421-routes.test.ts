import { afterAll, describe, expect, it, vi } from 'vitest';
import { harness, json, person, read, SAME_ORIGIN, type Person } from './helpers/oauth-agent.js';

/** MUT-2421 with MORE_CURRENCIES on: a business and its expenses in the four currencies. */
vi.hoisted(() => {
  process.env.MORE_CURRENCIES = 'true';
});
afterAll(() => {
  delete process.env.MORE_CURRENCIES;
});

let seq = 0;
const as = (p: Person, extra: Record<string, string> = {}) => ({ ...p.cookie, ...SAME_ORIGIN, 'idempotency-key': `mut2421-test-key-${++seq}`, ...extra });

describe('MUT-2421, switch on', () => {
  it.each(['GBP', 'EGP', 'LBP', 'KWD'])('makes a business in %s and records an expense in it', async (currency) => {
    const h = harness();
    const p = await person(h);
    const made = await h.app.request('/v1/profiles', json({ name: 'Cedar', type: 'BUSINESS', defaultCurrency: currency, timezone: 'Asia/Hebron', currencies: [currency] }, as(p)));
    expect(made.status).toBe(201);
    const profile = await read(made);
    const amount = currency === 'KWD' ? '1.234' : '4500000000.00';
    const res = await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-24', amount, currency }, as(p, { 'x-mutaba3a-profile': profile.id as string })));
    expect(res.status).toBe(201);
    expect(await read(res)).toMatchObject({ amount, currency });
  });

  it('offers all eight on /v1/me', async () => {
    const h = harness();
    const p = await person(h);
    const me = await read(await h.app.request('/v1/me', { headers: p.cookie }));
    expect(me.currencies).toEqual(['ILS', 'USD', 'EUR', 'JOD', 'GBP', 'EGP', 'LBP', 'KWD']);
  });

  it('tells the website', async () => {
    const res = await harness().app.request('/v1/self-service');
    expect(res.status).toBe(200);
    expect((await read(res)).newCurrencies).toBe(true);
  });
});
