import { describe, expect, it } from 'vitest';
import { byLikeness, isLookalike, type MoneyIn, type Recorded } from '../lookalike.js';

const money = (over: Partial<MoneyIn> = {}): MoneyIn => ({ currency: 'ILS', amountMinor: 100_000n, withheldMinor: 0n, receivedOn: '2026-12-20', customerId: 'c1', chequeNumber: null, onStatement: false, ...over });

describe('two entries that may be the same money (MUT-2560)', () => {
  it.each([
    ['the same client, amount and day', {}, true],
    ['seven days apart, across a month', { receivedOn: '2026-12-27' }, true],
    ['eight days apart', { receivedOn: '2026-12-28' }, false],
    ['one without a client', { customerId: null }, true],
    ['two different clients', { customerId: 'c2' }, false],
    ['another currency', { currency: 'USD' }, false],
    ['another amount', { amountMinor: 100_001n }, false],
    ['the amount before tax withheld here, what arrived there', { amountMinor: 125_000n, withheldMinor: 25_000n }, true],
    ['one already on a bank statement', { onStatement: true }, true],
    ['a cheque against an entry with no cheque', { chequeNumber: '7' }, true],
  ])('%s', (_, over, expected) => {
    expect(isLookalike(money(), money(over))).toBe(expected);
    expect(isLookalike(money(over), money())).toBe(expected);
  });

  it('two bank rows, or two cheques, are two payments; the same cheque is one', () => {
    expect(isLookalike(money({ onStatement: true }), money({ onStatement: true }))).toBe(false);
    expect(isLookalike(money({ chequeNumber: '7' }), money({ chequeNumber: '8' }))).toBe(false);
    expect(isLookalike(money({ chequeNumber: '7' }), money({ chequeNumber: '7' }))).toBe(true);
  });

  it('puts the same client first, then the nearest day', () => {
    const entry = (id: string, over: Partial<MoneyIn>) => ({ payment: { id, createdAt: new Date(0) }, money: money(over) }) as unknown as Recorded;
    const sorted = [entry('noClient', { customerId: null }), entry('far', { receivedOn: '2026-12-25' }), entry('near', { receivedOn: '2026-12-21' })].sort(byLikeness(money()));
    expect(sorted.map((r) => r.payment.id)).toEqual(['near', 'far', 'noClient']);
  });
});
