import { describe, expect, it } from 'vitest';
import { buyerName } from './buyerName';

describe('buyerName (MUT-1177)', () => {
  it('is the name the document prints', () => expect(buyerName({ customer: { name: 'Sami', walkIn: true } }, 'Walk-in customer')).toBe('Sami'));
  it('reads a nameless walk-in as the walk-in', () => expect(buyerName({ customer: { walkIn: true } }, 'Walk-in customer')).toBe('Walk-in customer'));
  it('is empty for a document with no buyer', () => expect(buyerName({ customer: {} }, 'Walk-in customer')).toBe(''));
});
