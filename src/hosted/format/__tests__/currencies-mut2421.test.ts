import { describe, expect, it } from 'vitest';
import { currencyExponent, formatAmount, parseAmountInput } from '../../../lib/utils';
import { currencyOptionLabel, priceDecimalsOf, priceTooPrecise } from '../../data/documentCurrency';
import { HOSTED_CURRENCIES, minorToDecimal, setServerCurrencies } from '../currencies';
import { faqCurrencyKeys } from '../../../pages/landing/landingCopy';
import { fetchDoors } from '../../../pages/landing/signupDoor';

describe('MUT-2421: GBP, EGP, LBP, KWD on the portal', () => {
  it('offers what the server accepts: the live four until it lists more', () => {
    const live = ['USD', 'ILS', 'EUR', 'JOD'];
    expect(HOSTED_CURRENCIES).toEqual(live);
    setServerCurrencies(['ILS', 'USD', 'EUR', 'JOD', 'GBP', 'EGP', 'LBP', 'KWD']);
    expect(HOSTED_CURRENCIES).toEqual([...live, 'GBP', 'EGP', 'LBP', 'KWD']);
    setServerCurrencies(['ILS', 'USD', 'EUR', 'JOD']);
    expect(HOSTED_CURRENCIES).toEqual(live);
    setServerCurrencies(undefined);
    expect(HOSTED_CURRENCIES).toEqual(live);
  });

  it('names them on the website only when the server says so', async () => {
    expect(faqCurrencyKeys(false)).toEqual(['USD', 'ILS', 'EUR', 'JOD'].map((c) => `landing.currency.${c}`));
    expect(faqCurrencyKeys(true)).toHaveLength(8);
    const doors = (body: object) => fetchDoors('https://portal.test', async () => Response.json(body));
    expect(await doors({ signup: true })).not.toHaveProperty('newCurrencies');
    expect(await doors({ newCurrencies: true })).toMatchObject({ newCurrencies: true });
  });

  it('gives the Kuwaiti dinar three decimals', () => {
    expect(currencyExponent('KWD')).toBe(3);
    expect(minorToDecimal(1234, 'KWD')).toBe('1.234');
    expect(priceDecimalsOf('KWD')).toBe(3);
    expect(priceTooPrecise('1.234', 'KWD')).toBe(false);
    expect(priceTooPrecise('1.234', 'LBP')).toBe(true);
  });

  it('writes a pound amount in the billions exactly', () => {
    expect(minorToDecimal(999999999999999, 'LBP')).toBe('9999999999999.99');
    expect(formatAmount(123456789000000, 'LBP')).toContain('1,234,567,890,000');
  });

  it('labels sterling with its sign and the others by code', () => {
    expect(currencyOptionLabel('GBP')).toBe('GBP £');
    expect(currencyOptionLabel('LBP')).toBe('LBP');
  });

  it.each([
    ['£12.50', 'GBP', 1250],
    ['GBP 12.50', 'GBP', 1250],
    ['E£300', 'EGP', 30000],
    ['450,000 LBP', 'LBP', 45000000],
    ['KD 1.250', 'KWD', 1250],
  ] as const)('reads the typed amount %j', (text, currency, minor) => {
    expect(parseAmountInput(text, { currency })).toBe(minor);
  });
});
