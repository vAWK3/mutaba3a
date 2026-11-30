import { describe, expect, it } from 'vitest';
import { madeInOf } from '../serializers.js';

/** MUT-964: where a record was made, from the origin data each record already keeps. */
describe('madeInOf', () => {
  it('an installment or a retainer charge is Malafat’s; an Owed entry or an issued document is MTB3A’s', () => {
    expect(madeInOf({ kind: 'receivable', origin: 'INSTALLMENT' })).toBe('MALAFAT');
    expect(madeInOf({ kind: 'receivable', origin: 'RETAINER_CHARGE' })).toBe('MALAFAT');
    expect(madeInOf({ kind: 'receivable', origin: 'ADJUSTMENT' })).toBe('MTB3A');
    expect(madeInOf({ kind: 'receivable', origin: 'ISSUED_DOCUMENT' })).toBe('MTB3A');
  });

  it('a payment recorded through Malafat’s key, or by Malafat as the person, is Malafat’s', () => {
    expect(madeInOf({ kind: 'payment', origin: 'INTEGRATION', captureSource: null })).toBe('MALAFAT');
    expect(madeInOf({ kind: 'payment', origin: 'CAPTURE', captureSource: 'malafat' })).toBe('MALAFAT');
    expect(madeInOf({ kind: 'payment', origin: 'CAPTURE', captureSource: 'app' })).toBe('MTB3A');
    expect(madeInOf({ kind: 'payment', origin: 'ISSUED_DOCUMENT', captureSource: null })).toBe('MTB3A');
  });

  it('an expense Malafat recorded as the person is Malafat’s, every other is MTB3A’s', () => {
    expect(madeInOf({ kind: 'expense', captureSource: 'malafat' })).toBe('MALAFAT');
    for (const source of ['app', 'mcp', 'share', null]) expect(madeInOf({ kind: 'expense', captureSource: source })).toBe('MTB3A');
  });
});
