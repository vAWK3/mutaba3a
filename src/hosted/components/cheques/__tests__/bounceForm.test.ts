import { describe, expect, it } from 'vitest';
import { bounceBody, bounceErrors, type BounceDraft } from '../bounceForm';

const base: BounceDraft = { code: '2', note: '', returnedOn: '2026-12-10', fee: '', saveFee: true };

describe('bounceErrors', () => {
  it('needs a reason', () => expect(bounceErrors({ ...base, code: '' }, '2026-12-18').code).toBeDefined());
  it('needs the bank words with Other', () => expect(bounceErrors({ ...base, code: 'OTHER' }, '2026-12-18').note).toBeDefined());
  it('refuses a day in the future', () => expect(bounceErrors({ ...base, returnedOn: '2026-12-19' }, '2026-12-18').date).toBeDefined());
  it('refuses a bad or zero fee, accepts none or a decimal', () => {
    expect(bounceErrors({ ...base, fee: 'abc' }, '2026-12-18').fee).toBeDefined();
    expect(bounceErrors({ ...base, fee: '0' }, '2026-12-18').fee).toBeDefined();
    expect(bounceErrors({ ...base, fee: '' }, '2026-12-18')).toEqual({});
    expect(bounceErrors({ ...base, fee: '12,50' }, '2026-12-18')).toEqual({});
  });
});

describe('bounceBody', () => {
  it('sends the code and day only', () => expect(bounceBody(base, 'ILS')).toEqual({ returnedOn: '2026-12-10', returnReasonCode: '2' }));
  it('adds the note with Other and the fee in the cheque currency', () => {
    expect(bounceBody({ ...base, code: 'OTHER', note: ' x ', fee: '12,5', saveFee: false }, 'ILS')).toEqual({
      returnedOn: '2026-12-10',
      returnReasonCode: 'OTHER',
      returnReasonNote: 'x',
      bankFee: { amount: '12.5', currency: 'ILS', saveAsExpense: false },
    });
  });
});
