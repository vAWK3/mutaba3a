import { describe, expect, it } from 'vitest';
import { documentedOf } from '../documented-charge.js';

const doc = (over: Partial<Parameters<typeof documentedOf>[2][number]> = {}) => ({ receivableId: null, shareReceivableId: null, paymentId: null, ...over });

/** MUT-2845 (ADR-834): which charges a correction must leave as they are. */
describe('documentedOf', () => {
  it('counts a document on the charge, and no other charge', () => {
    expect(documentedOf(['a', 'b'], [], [doc({ receivableId: 'a' })], [])).toEqual(['a']);
  });

  it('counts a receipt on a payment that ever paid the charge, a returned cheque included', () => {
    // `paid` holds every allocation there was, whatever became of its payment.
    expect(documentedOf(['a', 'b'], [{ receivableId: 'a', paymentId: 'cheque' }, { receivableId: 'b', paymentId: 'cash' }], [doc({ paymentId: 'cheque' })], [])).toEqual(['a']);
  });

  it('counts a lump sum’s document only on the share it is for', () => {
    const paid = [{ receivableId: 'a', paymentId: 'lump' }, { receivableId: 'b', paymentId: 'lump' }];
    expect(documentedOf(['a', 'b'], paid, [doc({ shareReceivableId: 'b', paymentId: 'lump' })], [])).toEqual(['b']);
  });

  it('counts an invoice issued elsewhere, on the charge or its payment', () => {
    expect(documentedOf(['a', 'b', 'c'], [{ receivableId: 'b', paymentId: 'p' }], [], ['a', 'p'])).toEqual(['a', 'b']);
  });
});
