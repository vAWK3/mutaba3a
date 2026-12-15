import { describe, expect, it } from 'vitest';
import { countQueryOf, listQueryOf } from '../issuedListQuery';
import { parseDocumentsList } from '../filters';

/** MUT-1975: the Quotes filter on Income › Documents is the type QUOTE, with an optional quote state. */
describe('the Quotes filter (MUT-1975)', () => {
  it('reads quotes and a quote state from the URL; an unknown state is dropped', () => {
    expect(parseDocumentsList({ quotes: '1', quoteState: 'partly' })).toEqual({ quotes: true, quoteState: 'partly' });
    expect(parseDocumentsList({ quotes: true, quoteState: 'paid' })).toEqual({ quotes: true });
    expect(parseDocumentsList({ quoteState: 'open' })).toEqual({});
  });
  it('lists quotes only, in the chosen state; the payment chip does not apply', () => {
    expect(listQueryOf({ quotes: true, quoteState: 'expired', state: 'unpaid', q: 'acme' }, false, undefined)).toEqual({ docType: 'QUOTE', quoteState: 'expired', q: 'acme' });
    expect(listQueryOf({ quotes: true }, false, undefined)).toEqual({ docType: 'QUOTE' });
  });
  it('counts every chip under the other filters, whichever chip is on', () => {
    expect(countQueryOf({ quotes: true, quoteState: 'open', q: 'acme', sort: 'amount_asc' }, false, undefined)).toEqual({ q: 'acme' });
    expect(countQueryOf({ state: 'unpaid', month: '2026-12' }, false, 'c1')).toEqual({ customerId: 'c1', from: '2026-12-01', to: '2026-12-31' });
  });
});
