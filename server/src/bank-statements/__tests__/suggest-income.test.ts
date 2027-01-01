import { describe, expect, it } from 'vitest';
import { rowKeyOf } from '../read.js';
import { rowKeyHash, suggest, type DecidedRow, type PaymentCandidate, type SuggestCandidate, type SuggestContext } from '../suggest.js';
import type { StatementReading, StatementTransaction } from '../types.js';

/** MUT-2558: money in against recorded payments, card refunds, and rows another statement already brought. All invented. */

const T = (n: number) => new Date(Date.UTC(2026, 10, 20, n));

function tx(description: string, amountMinor: string, over: Partial<StatementTransaction> & { occurrence?: number } = {}): StatementTransaction {
  const { occurrence = 0, ...rest } = over;
  const base = { page: 1, date: '2026-11-10', category: null, currency: 'ILS' as const, original: null, installment: null, balanceMinor: null, ...rest };
  return { ...base, description, amountMinor, rowKey: rowKeyOf({ accountTail: '1111', date: base.date, amountMinor, currency: base.currency, description, occurrence }) };
}
const reading = (transactions: StatementTransaction[], over: Partial<StatementReading> = {}): StatementReading => ({ kind: 'bank', accountTail: '1111', statementDate: '2026-11-30', currency: 'ILS', transactions, unreadable: [], undecided: [], checks: [], ...over });
const paid = (id: string, over: Partial<PaymentCandidate> = {}): PaymentCandidate => ({ id, amountMinor: 50_000n, currency: 'ILS', receivedOn: '2026-11-10', customerId: null, customerName: null, texts: [], cheque: null, createdAt: T(0), ...over });
const cedar = { customerId: 'c-cedar', customerName: 'Cedar Studio' };
const olive = { customerId: 'c-olive', customerName: 'Olive House' };
const customers = [{ id: 'c-cedar', name: 'Cedar Studio' }, { id: 'c-olive', name: 'Olive House' }];
const expense = (id: string, over: Partial<SuggestCandidate> = {}): SuggestCandidate => ({ id, amountMinor: 50_000n, currency: 'ILS', occurredOn: '2026-11-10', vendor: 'Sun Bakery', categoryId: null, ...over });
const context = (over: Partial<SuggestContext> = {}): SuggestContext => ({ priorKeys: new Map(), ownTails: new Set(), candidates: [], vendors: [], customers, payments: [], malafat: false, ...over });
const row = tx('Transfer in', '50000');
const first = (r: StatementReading, c: Partial<SuggestContext>) => suggest(r, context(c)).transactions[0]!;
const link = (id: string) => ({ choice: 'LINK', reason: 'match', link: { kind: 'payment', id } });

describe('one row, one payment', () => {
  it('links the only payment of the amount within 3 days either side, and lists it with its client', () => {
    for (const receivedOn of ['2026-11-07', '2026-11-13'] as const) expect(first(reading([row]), { recorded: [paid('p1', { ...cedar, receivedOn })] }).suggestion).toEqual(link('p1'));
    expect(first(reading([row]), { recorded: [paid('p1', cedar)] }).matches).toEqual([{ kind: 'payment', id: 'p1', score: 1, daysApart: 0, reasons: ['currency', 'amount', 'date'], vendorMatch: 'unknown', occurredOn: '2026-11-10', vendor: 'Cedar Studio' }]);
  });

  it('4 to 7 days apart it asks, unless the row names the client or prints the reference; at 8 it is income', () => {
    const at4 = { recorded: [paid('p1', { ...cedar, receivedOn: '2026-11-06' as const })] };
    expect(first(reading([row]), at4).suggestion).toEqual({ choice: 'SKIP', reason: 'choose' });
    expect(first(reading([tx('CEDAR STUDIO transfer', '50000')]), at4).suggestion).toEqual(link('p1'));
    expect(first(reading([tx('Transfer inv-2041', '50000')]), { recorded: [paid('p1', { receivedOn: '2026-11-03', texts: ['inv-2041'] })] }).suggestion).toEqual(link('p1'));
    expect(first(reading([tx('CEDAR STUDIO transfer', '50000')]), { recorded: [paid('p1', { ...cedar, receivedOn: '2026-11-02' })] })).toMatchObject({ suggestion: { choice: 'INCOME', customerId: 'c-cedar' }, matches: [] });
  });

  it('another amount or another currency is never a match', () => {
    for (const p of [paid('p1', { amountMinor: 50_001n }), paid('p1', { amountMinor: 49_999n }), paid('p1', { currency: 'USD' })]) expect(first(reading([row]), { recorded: [p] })).toMatchObject({ suggestion: { choice: 'INCOME', reason: null }, matches: [] });
  });

  it('a row naming one client is not another client’s payment: income, with that payment still listed', () => {
    const result = first(reading([tx('OLIVE HOUSE transfer', '50000')]), { recorded: [paid('p1', cedar)] });
    expect(result.suggestion).toEqual({ choice: 'INCOME', reason: null, customerId: 'c-olive' });
    expect(result.matches).toMatchObject([{ id: 'p1', vendorMatch: 'different' }]);
  });

  it('a deposit that covers two payments is linked to neither', () => {
    const result = first(reading([tx('Transfer in', '80000')]), { recorded: [paid('p1', { amountMinor: 50_000n }), paid('p2', { amountMinor: 30_000n })] });
    expect(result).toMatchObject({ suggestion: { choice: 'INCOME' }, matches: [] });
  });

  it('a Malafat-fed profile keeps its rule: skipped, and no payment is named', () => {
    expect(first(reading([row]), { malafat: true, recorded: [paid('p1')] })).toMatchObject({ suggestion: { choice: 'SKIP', reason: 'malafat' }, matches: [] });
  });
});

describe('what the person paid themselves (MUT-2622)', () => {
  const own = { amountMinor: 50_000n, currency: 'ILS', occurredOn: '2026-11-09' as const };

  it('the transfer from their business is skipped, once for each withdrawal', () => {
    const two = reading([row, tx('Transfer in', '50000', { occurrence: 1 })]);
    expect(suggest(two, context({ ownPaid: [own] })).transactions.map((t) => [t.suggestion.choice, t.suggestion.reason])).toEqual([['SKIP', 'own'], ['INCOME', null]]);
  });

  it('another amount, or a date more than 7 days off, is income', () => {
    for (const other of [{ ...own, amountMinor: 50_001n }, { ...own, occurredOn: '2026-11-01' as const }]) expect(first(reading([row]), { ownPaid: [other] }).suggestion.choice).toBe('INCOME');
  });
});

describe('cheques', () => {
  const cheque = (state: 'IN_HAND' | 'DEPOSITED' | 'CLEARED', maturityOn = '2026-11-08' as const) => paid('p1', { receivedOn: '2026-09-01', cheque: { handedOn: '2026-09-01', maturityOn, state } });
  it('one that went to the bank is linked around its own date, not the day it was received', () => {
    expect(first(reading([row]), { recorded: [cheque('DEPOSITED')] }).suggestion).toEqual(link('p1'));
    expect(first(reading([row]), { recorded: [cheque('CLEARED')] }).suggestion).toEqual(link('p1'));
  });
  it('one still in hand asks', () => expect(first(reading([row]), { recorded: [cheque('IN_HAND')] }).suggestion.reason).toBe('choose'));
  it('outside 3 days before to 10 after its date it is not the row', () => {
    const on = (date: string) => first(reading([tx('Transfer in', '50000', { date })]), { recorded: [cheque('CLEARED')] }).suggestion.choice;
    expect([on('2026-11-04'), on('2026-11-05'), on('2026-11-18'), on('2026-11-19')]).toEqual(['INCOME', 'LINK', 'LINK', 'INCOME']);
  });
});

describe('several fit', () => {
  it('asks, listing them best first; the one client the row names is linked', () => {
    const recorded = [paid('p1', { ...olive, receivedOn: '2026-11-08' }), paid('p2', cedar)];
    expect(first(reading([row]), { recorded })).toMatchObject({ suggestion: { choice: 'SKIP', reason: 'choose' }, matches: [{ id: 'p2' }, { id: 'p1' }] });
    expect(first(reading([tx('Olive House', '50000')]), { recorded }).suggestion).toEqual(link('p1'));
    expect(first(reading([tx('Olive House', '50000')]), { recorded: [paid('p1', olive), paid('p2', olive)] }).suggestion.reason).toBe('choose');
  });

  it('two rows never take one payment: the nearer day wins, the other is new income', () => {
    const rows = [tx('Transfer in', '50000', { date: '2026-11-12' }), tx('Transfer in', '50000', { date: '2026-11-10' })];
    expect(suggest(reading(rows), context({ recorded: [paid('p1')] })).transactions.map((r) => r.suggestion.choice)).toEqual(['INCOME', 'LINK']);
  });

  const rows = [tx('Transfer A', '50000'), tx('Transfer B', '50000')];
  const decided = (rowKey: string, d: Partial<DecidedRow>) => new Map([[rowKey, { choice: null, link: null, updatedAt: T(5), ...d }]]);
  it('a payment the person linked leaves the other rows’ lists, and links no other row by itself', () => {
    const { transactions } = suggest(reading(rows), context({ recorded: [paid('p1'), paid('p2')] }), decided(rows[0]!.rowKey, { choice: 'LINK', link: { kind: 'payment', id: 'p1' } }));
    expect(transactions[1]).toMatchObject({ suggestion: { choice: 'SKIP', reason: 'choose' }, matches: [{ id: 'p2' }] });
    const one = suggest(reading(rows), context({ recorded: [paid('p1')] }), decided(rows[1]!.rowKey, { choice: 'LINK', link: { kind: 'payment', id: 'p1' } }));
    expect(one.transactions[0]).toMatchObject({ suggestion: { choice: 'INCOME' }, matches: [] });
  });
  it('a row the person decided takes no payment from another', () => {
    const { transactions } = suggest(reading(rows), context({ recorded: [paid('p1')] }), decided(rows[0]!.rowKey, { choice: 'INCOME' }));
    expect(transactions[1]!.suggestion).toEqual(link('p1'));
  });
  it('Income chosen before the payment was recorded no longer answers the row; chosen after, it does', () => {
    const at = (createdAt: Date) => suggest(reading([row]), context({ recorded: [paid('p1', { createdAt })] }), decided(row.rowKey, { choice: 'INCOME' })).outdated;
    expect(at(T(6))).toEqual([row.rowKey]);
    expect(at(T(4))).toEqual([]);
  });
  it('a payment of the client they chose asks again too, when the row names another client', () => {
    const named = tx('OLIVE HOUSE transfer', '50000');
    const at = (customerId: string | null) => suggest(reading([named]), context({ recorded: [paid('p1', { ...cedar, createdAt: T(6) })] }), decided(named.rowKey, { choice: 'INCOME', customerId })).outdated;
    expect(at('c-cedar')).toEqual([named.rowKey]);
    expect(at('c-olive')).toEqual([]);
  });
  it('and the row is then that payment, never income for the client it names (MUT-2763)', () => {
    const named = tx('OLIVE HOUSE transfer', '50000');
    const ask = (recorded: PaymentCandidate[]) => suggest(reading([named]), context({ recorded }), decided(named.rowKey, { choice: 'INCOME', customerId: 'c-cedar' })).transactions[0]!;
    const late = paid('p1', { ...cedar, createdAt: T(6) });
    expect(ask([late]).suggestion).toEqual(link('p1'));
    expect(ask([late, paid('p2', { ...cedar, createdAt: T(6) })]).suggestion).toEqual({ choice: 'SKIP', reason: 'choose' });
    expect(ask([late, paid('p3', { ...olive, createdAt: T(6) })]).suggestion).toEqual({ choice: 'SKIP', reason: 'choose' });
  });
  it('two rows and one payment of that client: one takes it, and the other keeps what the person chose (MUT-2763)', () => {
    const two = [tx('OLIVE HOUSE transfer', '50000'), tx('OLIVE HOUSE transfer', '50000', { occurrence: 1 })];
    const both = new Map(two.map((r): [string, DecidedRow] => [r.rowKey, { choice: 'INCOME', link: null, customerId: 'c-cedar', updatedAt: T(5) }]));
    const { transactions, outdated } = suggest(reading(two), context({ recorded: [paid('p1', { ...cedar, createdAt: T(6) })] }), both);
    expect(transactions[0]!.suggestion).toEqual(link('p1'));
    expect(outdated).toEqual([two[0]!.rowKey]);
  });
  it('a payment the person saw and left is never linked by itself when another comes in (MUT-2763)', () => {
    const ask = (customerId: string | null, seen: PaymentCandidate, description = 'Transfer in') => {
      const r = tx(description, '50000');
      const out = suggest(reading([r]), context({ recorded: [seen, paid('p2', { createdAt: T(6) })] }), decided(r.rowKey, { choice: 'INCOME', customerId }));
      return [out.outdated.length, out.transactions[0]!.suggestion];
    };
    const choose = [1, { choice: 'SKIP', reason: 'choose' }];
    expect(ask('c-cedar', paid('p1', { ...cedar, createdAt: T(4) }))).toEqual(choose);
    expect(ask(null, paid('p1', { ...cedar, createdAt: T(4) }), 'CEDAR STUDIO transfer')).toEqual(choose);
  });
  it('two that came in since: linking one to another row still asks about the other (MUT-2763)', () => {
    for (const customerId of [null, 'c-cedar']) {
      const two = [paid('p1', { ...cedar, createdAt: T(6) }), paid('p2', { ...cedar, createdAt: T(6) })];
      const choices = new Map<string, DecidedRow>([[rows[0]!.rowKey, { choice: 'INCOME', link: null, customerId, updatedAt: T(5) }], [rows[1]!.rowKey, { choice: 'LINK', link: { kind: 'payment', id: 'p1' }, updatedAt: T(7) }]]);
      const out = suggest(reading(rows), context({ recorded: two }), choices);
      expect(out.outdated).toEqual([rows[0]!.rowKey]);
      expect(out.transactions[0]).toMatchObject({ suggestion: { choice: 'SKIP', reason: 'choose' }, matches: [{ id: 'p2' }] });
    }
  });
  it('a payment of a client nobody named leaves the income as chosen; of the one the bank names, it asks (MUT-2763)', () => {
    const at = (description: string) => {
      const r = tx(description, '50000');
      return suggest(reading([r]), context({ recorded: [paid('p1', { ...olive, createdAt: T(6) })] }), decided(r.rowKey, { choice: 'INCOME', customerId: 'c-cedar' }));
    };
    expect(at('Transfer in').outdated).toEqual([]);
    expect(at('OLIVE HOUSE transfer').outdated).toHaveLength(1);
    expect(at('OLIVE HOUSE transfer').transactions[0]!.suggestion).toEqual({ choice: 'SKIP', reason: 'choose' });
  });
});

describe('a row whose sign was not read', () => {
  it('stays Skip and lists the payments of its amount', () => {
    const undecided = [{ page: 1, date: '2026-11-10', description: 'Mystery', amountMinor: '50000', currency: 'ILS' as const, rowKey: 'u1' }];
    expect(suggest(reading([], { undecided }), context({ recorded: [paid('p1')] })).undecided[0]).toMatchObject({ suggestion: { choice: 'SKIP', reason: 'sign' }, matches: [{ kind: 'payment', id: 'p1' }] });
  });
});

describe('money in on a card statement is money back', () => {
  const back = tx('LMORE ONLINE', '50000');
  const card = reading([back], { kind: 'card' });
  it('is a refund with no expense when none fits, never income', () => {
    expect(first(card, {})).toMatchObject({ suggestion: { choice: 'EXPENSE', reason: 'refund' }, matches: [] });
    expect(first(card, {}).suggestion.refundOf).toBeUndefined();
  });
  it('names the one expense of the amount within 3 days, whatever its vendor', () => {
    expect(first(card, { candidates: [expense('e1', { vendor: 'Lamps & More', occurredOn: '2026-11-09', categoryId: 'cat' })] })).toMatchObject({ suggestion: { choice: 'EXPENSE', reason: 'refund', categoryId: 'cat', refundOf: { kind: 'expense', id: 'e1' } }, matches: [{ kind: 'expense', id: 'e1' }] });
    expect(first(card, { candidates: [expense('e1', { vendor: 'Lamps & More', occurredOn: '2026-11-06' })] }).suggestion.refundOf).toBeUndefined();
  });
  it('names none when two fit, and lists both', () => {
    const result = first(card, { candidates: [expense('e1', { categoryId: 'a' }), expense('e2', { vendor: 'Gas station', categoryId: 'b' })] });
    expect(result.suggestion).toEqual({ choice: 'EXPENSE', reason: 'refund' });
    expect(result.matches).toHaveLength(2);
  });
  it('one expense is refunded by one row', () => {
    const rows = [back, tx('LMORE ONLINE', '50000', { occurrence: 1 })];
    expect(suggest(reading(rows, { kind: 'card' }), context({ candidates: [expense('e1')] })).transactions.map((r) => r.suggestion.refundOf?.id)).toEqual(['e1', undefined]);
  });
  it('a recorded payment of the amount is offered, not chosen', () => {
    expect(first(card, { recorded: [paid('p1')] })).toMatchObject({ suggestion: { choice: 'EXPENSE', reason: 'refund' }, matches: [{ kind: 'payment', id: 'p1' }] });
  });
  it('a statement of unknown kind: only the words for a refund make it one; a bank’s credit is a deposit', () => {
    for (const text of ['זיכוי חנות ספורט', 'REFUND sport shop', 'REVERSAL sport shop', 'استرجاع متجر', 'إرجاع متجر']) {
      expect(first(reading([tx(text, '50000')], { kind: 'unknown' }), {}).suggestion.reason).toBe('refund');
      expect(first(reading([tx(text, '50000')]), {}).suggestion.choice).toBe('INCOME');
    }
    for (const text of [back.description, 'CREDIT sport shop']) {
      expect(first(reading([tx(text, '50000')], { kind: 'unknown' }), {}).suggestion.choice).toBe('INCOME');
    }
  });
  it('on a bank statement a refund stays one, unless the row also names the client of a payment that fits', () => {
    const candidates = [expense('e1', { vendor: 'Cedar Studio' })];
    expect(first(reading([tx('CEDAR STUDIO', '50000')]), { candidates, recorded: [paid('p1', olive)] }).suggestion.reason).toBe('refund');
    expect(first(reading([tx('CEDAR STUDIO', '50000')]), { candidates, recorded: [paid('p1', cedar)] })).toMatchObject({ suggestion: { choice: 'SKIP', reason: 'choose' }, matches: [{ kind: 'payment', id: 'p1' }] });
  });
});

describe('a row another confirmed statement brought', () => {
  const had = (readId: string, amountMinor = '50000', over: { date?: string; currency?: string } = {}) => ({ readId, statementMonth: '2026-10', date: '2026-11-10', currency: 'ILS', amountMinor, ...over });
  const dup = { choice: 'SKIP', reason: 'dup', statementMonth: '2026-10', probable: true };
  it('printed differently, money in or out, is a probable duplicate with that statement’s month', () => {
    expect(first(reading([row]), { confirmedRows: [had('r1')] }).suggestion).toEqual(dup);
    expect(first(reading([tx('SHOP', '-50000')]), { confirmedRows: [had('r1', '-50000')], candidates: [expense('e1')] }).suggestion).toEqual(dup);
  });
  it('another day, amount, currency or direction is not', () => {
    for (const other of [had('r1', '50000', { date: '2026-11-11' }), had('r1', '50001'), had('r1', '50000', { currency: 'USD' }), had('r1', '-50000')]) expect(first(reading([row]), { confirmedRows: [other] }).suggestion.choice).toBe('INCOME');
  });
  const twins = [tx('SHOP', '-50000'), tx('SHOP', '-50000', { occurrence: 1 })];
  const reasons = (c: Partial<SuggestContext>) => suggest(reading(twins), context(c)).transactions.map((r) => r.suggestion.reason);
  it('two equal purchases in one statement stay two; each row elsewhere covers one here, and statements don’t add up', () => {
    expect(reasons({})).toEqual([null, null]);
    expect(reasons({ confirmedRows: [had('r1', '-50000')] })).toEqual(['dup', null]);
    expect(reasons({ confirmedRows: [had('r1', '-50000'), had('r2', '-50000')] })).toEqual(['dup', null]);
    expect(reasons({ confirmedRows: [had('r1', '-50000'), had('r1', '-50000')] })).toEqual(['dup', 'dup']);
  });
  it('a row known by its own key is counted, so the second purchase stays', () => {
    const priorKeys = new Map([[rowKeyHash(twins[1]!.rowKey), { statementMonth: '2026-10' }]]);
    expect(reasons({ priorKeys, confirmedRows: [had('r1', '-50000')] })).toEqual([null, 'dup']);
  });
  it('the row key also moves with the account digits: the same text, printed once with them and once without', () => {
    const parts = { date: '2026-11-10', amountMinor: '50000', currency: 'ILS' as const, description: 'Transfer in', occurrence: 0 };
    expect(rowKeyOf({ ...parts, accountTail: null })).not.toBe(rowKeyOf({ ...parts, accountTail: '1111' }));
  });
});
