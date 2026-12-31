import { afterAll, describe, expect, it, vi } from 'vitest';
import { notesAmounts } from '../books-check/match.js';
import { currenciesNamed, moneyIn } from '../bank-statements/tokens.js';
import { convertToBase, crossRates, type EcbSnapshot } from '../fx-rates.js';
import { rateOn } from '../fx-history.js';
import { rateFor } from '../general-ledger/fx.js';
import { iqrPayload } from '../issuing/iqr.js';
import { exponentOf, formatMoney as printMoney } from '../issuing/pdf/model.js';
import { currencyExponent, formatMoney, parseMoney, SUPPORTED_CURRENCIES } from '../money.js';
import { currenciesOn, readUnsupportedCurrency } from '../receipts/extract/currency.js';
import { foldForMatch } from '../receipts/extract/normalize.js';
import { CURRENCY_SIGNS, STATEMENT_LABELS } from '../statements/pdf/labels.js';
import { MemoryLedgerStore } from '../repositories/memory.js';

// The switch is read when money.ts loads, so it is set before the imports above run.
vi.hoisted(() => {
  process.env.MORE_CURRENCIES = 'true';
});
afterAll(() => {
  delete process.env.MORE_CURRENCIES;
});

const SNAPSHOT: EcbSnapshot = { rateDate: '2026-12-31', perEur: { USD: 1.25, ILS: 4, GBP: 0.8 } };
const row = (text: string) => ({ text, folded: foldForMatch(text), conf: 0.9 }) as never;

describe('MUT-2421, switch on: GBP, EGP, LBP, KWD money', () => {
  it('appends the four after the existing ones', () => {
    expect(SUPPORTED_CURRENCIES).toEqual(['ILS', 'USD', 'EUR', 'JOD', 'GBP', 'EGP', 'LBP', 'KWD']);
  });

  it.each([['GBP', 2], ['EGP', 2], ['LBP', 2], ['KWD', 3]] as const)('%s has %i decimals', (code, digits) => {
    expect(currencyExponent(code)).toBe(digits);
  });

  it('reads and writes three dinar decimals', () => {
    expect(parseMoney('1.234', 'KWD').minor).toBe(1234n);
    expect(formatMoney({ minor: 1234n, currency: 'KWD' })).toBe('1.234');
  });

  it('holds a pound amount in the billions', () => {
    expect(formatMoney(parseMoney('9999999999999.99', 'LBP'))).toBe('9999999999999.99');
    expect(() => parseMoney('10000000000000.00', 'LBP')).toThrow();
  });
});

describe('MUT-2421: rates', () => {
  it('prices GBP from the ECB and gives no row for a currency the ECB does not price', () => {
    const rows = crossRates(SNAPSHOT, 'ILS');
    expect(rows.map((r) => r.currency)).toEqual(['ILS', 'USD', 'EUR', 'JOD', 'GBP']);
    expect(rows.find((r) => r.currency === 'GBP')).toEqual({ currency: 'GBP', rate: 0.2, derived: false });
  });

  it.each(['EGP', 'LBP', 'KWD'] as const)('answers only %s itself against an unpriced base', (base) => {
    expect(crossRates(SNAPSHOT, base)).toEqual([{ currency: base, rate: 1, derived: false }]);
  });

  it('keeps the other rows when the snapshot has no pound', () => {
    expect(crossRates({ ...SNAPSHOT, perEur: { USD: 1.25, ILS: 4 } }, 'ILS').map((r) => r.currency)).toEqual(['ILS', 'USD', 'EUR', 'JOD']);
  });

  it('never converts an unpriced currency', () => {
    expect(convertToBase([{ currency: 'EGP', minor: 100n }], crossRates(SNAPSHOT, 'ILS'), 'ILS')).toBeNull();
    expect(convertToBase([{ currency: 'USD', minor: 100n }], crossRates(SNAPSHOT, 'KWD'), 'KWD')).toBeNull();
    expect(convertToBase([{ currency: 'KWD', minor: 100n }], crossRates(SNAPSHOT, 'KWD'), 'KWD')).toBe(100n);
  });

  const history = (store: MemoryLedgerStore, rates: object) => ({
    store,
    url: 'https://fx.test/v1/latest',
    timeoutMs: 1000,
    now: () => new Date('2026-12-31T12:00:00Z'),
    fetch: (async () => Response.json({ base: 'EUR', date: '2026-11-20', rates })) as typeof fetch,
  });

  it('asks a stored day again for a pound it was stored without', async () => {
    const store = new MemoryLedgerStore();
    for (const [quote, rate] of [['USD', '1.25000000'], ['ILS', '4.00000000']] as const)
      await store.fxDaily.put({ date: '2026-11-20', base: 'EUR', quote, rate, publishedOn: '2026-11-20', source: 'ECB', fetchedAt: new Date() });
    const found = await rateOn(history(store, { USD: 1.25, ILS: 4, GBP: 0.8 }), '2026-11-20', 'GBP', 'ILS');
    expect(found).toMatchObject({ rate: '5.00000000', publishedOn: '2026-11-20', derived: false });
  });

  it('has no historical rate for an unpriced currency', async () => {
    const store = new MemoryLedgerStore();
    expect(await rateOn(history(store, { USD: 1.25, ILS: 4, GBP: 0.8 }), '2026-11-20', 'LBP', 'ILS')).toBeNull();
  });

  it('posts a pound to the books at the stored rate, and nothing for an unpriced currency', () => {
    const stored = { ecb: { publishedOn: '2026-11-20', usd: '1.25000000', ils: '4.00000000', gbp: '0.80000000' }, boi: null };
    expect(rateFor(stored, 'GBP', 'ILS', '2026-11-20')).toMatchObject({ rate: '5.00000000', source: 'ECB' });
    expect(rateFor(stored, 'KWD', 'ILS', '2026-11-20')).toBeNull();
    expect(rateFor(stored, 'USD', 'EGP', '2026-11-20')).toBeNull();
    expect(rateFor({ ...stored, ecb: { publishedOn: '2026-11-20', usd: '1.25', ils: '4' } }, 'GBP', 'ILS', '2026-11-20')).toBeNull();
  });
});

describe('MUT-2421: printing and reading', () => {
  it('prints a dinar with three decimals and pounds with their sign', () => {
    expect(exponentOf('KWD')).toBe(3);
    expect(printMoney(1234n, 'en', 'KWD')).toBe('KWD 1.234');
    expect(printMoney(1234n, 'en', 'GBP')).toBe('£12.34');
    expect(printMoney(123456789012n, 'ar', 'LBP')).toBe('1,234,567,890.12 LBP');
  });

  it('puts three dinar decimals in the document QR', () => {
    const doc = { currency: 'KWD', docType: 'RECEIPT', issuer: {}, customer: {}, number: 1, documentDate: '2026-12-31', grossMinor: 1234n, netMinor: 1234n, vatRateBasisPoints: 0 } as never;
    expect(iqrPayload(doc).sum).toBe('1.234');
  });

  it('reads an amount written in notes with its digits', () => {
    expect(notesAmounts('paid KWD 1.250 and EGP 20.5')).toEqual([{ currency: 'KWD', minor: 1250n }, { currency: 'EGP', minor: 2050n }]);
  });

  it('names each on the statement in three languages', () => {
    for (const labels of Object.values(STATEMENT_LABELS)) for (const code of SUPPORTED_CURRENCIES) expect(labels.currencies[code]).toBeTruthy();
    expect(CURRENCY_SIGNS.GBP).toBe('£');
  });

  it.each([
    ['Total £12.00', 'GBP'],
    ['Total GBP 12.00', 'GBP'],
    ['المجموع جنيه إسترليني 12.00', 'GBP'],
    ['Total 300.00 EGP', 'EGP'],
    ['Total E£ 300.00', 'EGP'],
    ['الإجمالي 300.00 ج.م', 'EGP'],
    ['الإجمالي 300.00 جنيه مصري', 'EGP'],
    ['Total LBP 450,000', 'LBP'],
    ['المجموع 450,000 ل.ل', 'LBP'],
    ['المجموع 450,000 ليرة لبنانية', 'LBP'],
    ['Total KWD 11.000', 'KWD'],
    ['Total KD 11.000', 'KWD'],
    ['المجموع 11.000 د.ك', 'KWD'],
    ['المجموع 11.000 دينار كويتي', 'KWD'],
    ['المجموع 11.000 دينار', 'JOD'],
  ])('reads %j as %s', (text, code) => {
    expect(currenciesOn(row(text))).toEqual({ supported: [code], unsupported: false });
  });

  it('leaves a bare pound word unknown', () => {
    expect(currenciesOn(row('المجموع 300 جنيه'))).toEqual({ supported: [], unsupported: true });
    expect(readUnsupportedCurrency([row('المجموع 300 جنيه')])).toBeNull();
  });

  it('reads an E£ amount on a statement as Egyptian, a £ one as sterling', () => {
    expect(moneyIn('SHOP E£ 5.00 then £ 6.00').map((t) => t.currency)).toEqual(['EGP', 'GBP']);
  });

  it('names the same currencies on a bank statement', () => {
    expect(currenciesNamed(foldForMatch('£ 5.00'))).toEqual(['GBP']);
    expect(currenciesNamed(foldForMatch('e£ 5.00'))).toEqual(['EGP']);
    expect(currenciesNamed(foldForMatch('5.000 kwd'))).toEqual(['KWD']);
    expect(currenciesNamed(foldForMatch('5 ل.ل'))).toEqual(['LBP']);
    expect(currenciesNamed(foldForMatch('5.000 دينار كويتي'))).toEqual(['KWD']);
    expect(currenciesNamed(foldForMatch('5 sar'))).toEqual(['other']);
  });
});
