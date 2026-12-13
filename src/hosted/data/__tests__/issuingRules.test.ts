import { describe, expect, it } from 'vitest';
import { issuableCurrency, rateDistance, shownRate, validRate } from '../issuingRules';
import type { IssuingRules } from '../../api/client';

const rules = (foreign: string[]) => ({ country: 'IL', live: true, rulesVersion: '1', rules: { currency: { base: 'ILS', issuing: ['ILS', ...foreign], foreign, rateSource: foreign.length ? 'BOI' : null }, vatTreatments: [] } }) as unknown as IssuingRules;

describe('foreign-currency rules and rates (MUT-1868)', () => {
  it('shows a rate to 4 decimals, cut not rounded', () => {
    expect(shownRate('3.65129999')).toBe('3.6512');
    expect(shownRate('3.65120000')).toBe('3.6512');
    expect(shownRate('3.6')).toBe('3.6');
  });

  it('accepts a rate above zero with at most 4 decimals and 6 digits before the point', () => {
    for (const ok of ['3.6', '3.6512', '123456.1', '1']) expect(validRate(ok)).toBe(true);
    for (const bad of ['', '0', '0.0000', '-1', '3.65123', '1234567', 'abc', '3,6']) expect(validRate(bad)).toBe(false);
  });

  it('names the direction against the official rate and flags more than 10% away, exactly', () => {
    expect(rateDistance('3.6000', '3.64200000')).toEqual({ direction: 'down', far: false });
    expect(rateDistance('4.2000', '3.64200000')).toEqual({ direction: 'up', far: true });
    expect(rateDistance('4.0062', '3.64200000')).toEqual({ direction: 'up', far: false });
    expect(rateDistance('4.0063', '3.64200000')).toEqual({ direction: 'up', far: true });
    expect(rateDistance('3.6420', '3.64200000')).toEqual({ direction: 'none', far: false });
    expect(rateDistance('3.6', null)).toEqual({ direction: 'none', far: false });
  });

  it('issues the base currency always and a foreign one only when the pack lists it', () => {
    expect(issuableCurrency('ILS', undefined)).toBe(true);
    expect(issuableCurrency('USD', undefined)).toBe(false);
    expect(issuableCurrency('USD', rules([]))).toBe(false);
    expect(issuableCurrency('USD', rules(['USD', 'EUR', 'JOD']))).toBe(true);
    expect(issuableCurrency('AED', rules(['USD', 'EUR', 'JOD']))).toBe(false);
  });
});
