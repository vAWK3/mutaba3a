import { describe, expect, it } from 'vitest';
import { withholdingTaxOn } from '../withholdingQueries';

/** MUT-1322 (ADR-710): the controls follow `withholding_tax` in /v1/me.features; a name that is missing reads as off. */
describe('withholdingTaxOn', () => {
  it('is on only when the API names withholding_tax', () => {
    expect(withholdingTaxOn(['cheques', 'withholding_tax'])).toBe(true);
    expect(withholdingTaxOn(['cheques'])).toBe(false);
    expect(withholdingTaxOn([])).toBe(false);
    expect(withholdingTaxOn(undefined)).toBe(false);
  });
});
