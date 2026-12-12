import { describe, expect, it } from 'vitest';
import { CELLOPARK_FIXTURES } from '../__fixtures__/cellopark.js';
import { readReceipt } from '../extract.js';

/**
 * MUT-1792 (AC4): the graded Cellopark fixtures. Every truth field must be read right, and no field the truth does not
 * name may be filled with a wrong value of a field it does (here: every filled field is checked against the truth).
 */
describe.each(CELLOPARK_FIXTURES)('$id ($layout layout)', ({ lines, receivedOn, truth }) => {
  const { suggestion } = readReceipt({ lines, pdfText: 'text layer' }, { readerVersion: 'graded', receivedOn });
  const value = (field: string) => (suggestion as unknown as Record<string, { value: unknown } | undefined>)[field]?.value;

  it.each(Object.keys(truth))('reads %s', (field) => {
    expect(value(field)).toBe(truth[field]);
  });

  it('fills no field wrong', () => {
    for (const field of Object.keys(truth)) expect(value(field), field).toBe(truth[field]);
    for (const field of ['email', 'allocationNumber', 'unsupportedCurrency', 'vatRateBasisPoints', 'referencedNumber']) expect(value(field), field).toBeUndefined();
  });

  it('reads the pdf-text source', () => {
    expect(suggestion.date?.source).toBe('pdf-text');
  });
});
