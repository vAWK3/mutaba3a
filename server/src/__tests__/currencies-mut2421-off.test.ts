import { beforeAll, describe, expect, it, vi } from 'vitest';
import { hasAmount } from '../accountant-messages/amount-guard.js';
import { currenciesNamed } from '../bank-statements/tokens.js';
import { notesAmounts } from '../books-check/match.js';
import { crossRates, FrankfurterSource } from '../fx-rates.js';
import { coreRules } from '../jurisdictions/core.js';
import { currencyExponent, exponentOfCode, isSupportedCurrency, SUPPORTED_CURRENCIES } from '../money.js';
import { currenciesOn, readUnsupportedCurrency } from '../receipts/extract/currency.js';
import { foldForMatch } from '../receipts/extract/normalize.js';
import { harness, json, person, read, SAME_ORIGIN, type Person } from './helpers/oauth-agent.js';

/** MUT-2421 with MORE_CURRENCIES unset, as it ships: the four codes are unknown, exactly as on the live server. */
beforeAll(() => {
  expect(process.env.MORE_CURRENCIES).toBeUndefined();
});

const NEW = ['GBP', 'EGP', 'LBP', 'KWD'];
const LIVE = ['ILS', 'USD', 'EUR', 'JOD'];
const row = (text: string) => ({ text, folded: foldForMatch(text), conf: 0.9 }) as never;
let seq = 0;
const as = (p: Person, extra: Record<string, string> = {}) => ({ ...p.cookie, ...SAME_ORIGIN, 'idempotency-key': `mut2421-off-key-${++seq}`, ...extra });

describe('MUT-2421, switch off', () => {
  it('knows the live four only, and still prints a stored row of the others at its own decimals', () => {
    expect([...SUPPORTED_CURRENCIES]).toEqual(LIVE);
    for (const code of NEW) expect(isSupportedCurrency(code)).toBe(false);
    expect(currencyExponent('KWD' as never)).toBe(3);
    expect(exponentOfCode('KWD')).toBe(3);
  });

  it('refuses each code on a write with the answer any unknown code gets', async () => {
    const h = harness();
    const p = await person(h);
    const write = async (currency: string) => {
      const res = await h.app.request('/v1/profiles', json({ name: 'Cedar', type: 'BUSINESS', defaultCurrency: currency, timezone: 'Asia/Hebron' }, as(p)));
      const body = await read(res);
      return { status: res.status, code: body.error.code, details: JSON.stringify(body.error.details) };
    };
    const unknown = await write('CHF');
    expect(unknown.status).toBe(422);
    for (const code of NEW) {
      expect(await write(code)).toEqual(unknown);
      for (const other of NEW) expect(unknown.details).not.toContain(other);
    }
  });

  it('lists none of them on /v1/me, in the served contract or as issuing currencies', async () => {
    const h = harness();
    const p = await person(h);
    expect((await read(await h.app.request('/v1/me', { headers: p.cookie }))).currencies).toEqual(LIVE);
    // Currency lists are enums; the optional `perEur.GBP` property of the public snapshot is never sent with the switch off.
    const enums: unknown[] = [];
    JSON.parse(await (await h.app.request('/openapi.json')).text(), (key, value) => {
      if (key === 'enum' && Array.isArray(value)) enums.push(...value);
      return value;
    });
    expect(enums).toContain('JOD');
    for (const code of NEW) expect(enums).not.toContain(code);
    expect(await read(await h.app.request('/v1/self-service'))).not.toHaveProperty('newCurrencies');
    expect(coreRules('PS', { timezone: 'Asia/Hebron', defaultCurrency: 'ILS' }).currency.issuing).toEqual(LIVE);
  });

  it('asks the rate source for what it asked before and gives the same rows', async () => {
    const fetch = vi.fn(async () => Response.json({ base: 'EUR', date: '2026-12-31', rates: { USD: 1.25, ILS: 4 } }));
    const snapshot = await new FrankfurterSource({ url: 'https://fx.test/v1/latest', timeoutMs: 1000, fetch: fetch as never }).latest();
    expect(new URL(String((fetch.mock.calls[0] as unknown[])[0])).searchParams.get('symbols')).toBe('USD,ILS');
    expect(crossRates(snapshot, 'ILS').map((r) => r.currency)).toEqual(LIVE);
  });

  it('reads receipts, statements, notes and messages as the live server does', () => {
    for (const [text, code] of [['Total 11.000 KWD', 'KWD'], ['Total £12.00', 'GBP'], ['Total 300.00 EGP', 'EGP']] as const) {
      expect(currenciesOn(row(text))).toEqual({ supported: [], unsupported: true });
      expect(readUnsupportedCurrency([row(text)])?.code).toBe(code);
    }
    expect(currenciesOn(row('Total LBP 450,000'))).toEqual({ supported: [], unsupported: false });
    expect(currenciesNamed(foldForMatch('£ 5.00'))).toEqual(['other']);
    expect(currenciesNamed(foldForMatch('5.000 kwd'))).toEqual([]);
    expect(currenciesNamed(foldForMatch('5.000 دينار كويتي'))).toEqual(['JOD']);
    expect(notesAmounts('paid KWD 1.250 and EGP 20.5')).toEqual([]);
    expect(hasAmount('paid 20 EGP')).toBe(false);
  });
});
