import { describe, expect, it } from 'vitest';
import { readStatement, rowKeyOf } from '../read.js';
import { dateRangeOf, paymentText, rowKeyHash, suggest, type SuggestCandidate, type SuggestContext } from '../suggest.js';
import type { StatementReading, StatementTransaction } from '../types.js';
import { englishBankText } from './fixtures.js';

/**
 * MUT-792: the suggestion rules at their boundaries. Pure: rows and candidates are built by hand; every name and amount
 * is invented.
 */

function tx(over: Partial<StatementTransaction> & { description: string; amountMinor: string }): StatementTransaction {
  const base = { page: 1, date: '2026-11-10', category: null, currency: 'ILS' as const, original: null, installment: null, balanceMinor: null };
  const rowKey = over.rowKey ?? rowKeyOf({ accountTail: '1111', date: over.date ?? base.date, amountMinor: over.amountMinor, currency: over.currency ?? 'ILS', description: over.description, occurrence: 0 });
  return { ...base, ...over, rowKey };
}

function reading(transactions: StatementTransaction[], over: Partial<StatementReading> = {}): StatementReading {
  return { kind: 'bank', accountTail: '1111', statementDate: '2026-11-30', currency: 'ILS', transactions, unreadable: [], undecided: [], checks: [], ...over };
}

const expense = (over: Partial<SuggestCandidate> & { id: string }): SuggestCandidate => ({ amountMinor: 5000n, currency: 'ILS', occurredOn: '2026-11-10', vendor: 'Sun Bakery', categoryId: null, ...over });

const context = (over: Partial<SuggestContext> = {}): SuggestContext => ({
  priorKeys: new Map(),
  ownTails: new Set(),
  candidates: [],
  vendors: [],
  customers: [],
  payments: [],
  malafat: false,
  ...over,
});

const only = (r: StatementReading, c: SuggestContext) => suggest(r, c).transactions[0]!;

describe('what a row becomes (MUT-792)', () => {
  it('money out is an Expense, with the category of the vendor it names', () => {
    const row = tx({ description: 'SUN BAKERY HAIFA', amountMinor: '-5000' });
    const result = only(reading([row]), context({ vendors: [{ name: 'Sun Bakery', categoryId: 'cat-food' }] }));
    expect(result.suggestion).toEqual({ choice: 'EXPENSE', reason: null, categoryId: 'cat-food' });
    expect(result.matches).toEqual([]);
  });

  it('money out with no known vendor is an Expense with no category', () => {
    expect(only(reading([tx({ description: 'UNKNOWN SHOP', amountMinor: '-5000' })]), context()).suggestion).toEqual({ choice: 'EXPENSE', reason: null });
  });

  it('money in is an Income, with a client when one earlier payment’s reference is the same text', () => {
    const row = tx({ description: 'Transfer INV-2041 Haddad', amountMinor: '120000' });
    const ctx = context({ payments: [{ customerId: 'c1', text: 'inv-2041' }], customers: [{ id: 'c2', name: 'Other Client' }] });
    expect(only(reading([row]), ctx).suggestion).toEqual({ choice: 'INCOME', reason: null, customerId: 'c1' });
  });

  it('money in names a client when exactly one client’s name is in the text; two payments of different clients name none', () => {
    const row = tx({ description: 'Salma Studio payment', amountMinor: '120000' });
    expect(only(reading([row]), context({ customers: [{ id: 'c1', name: 'Salma Studio' }, { id: 'c2', name: 'Other' }] })).suggestion).toEqual({ choice: 'INCOME', reason: null, customerId: 'c1' });
    const ctx = context({ payments: [{ customerId: 'a', text: 'inv-77' }, { customerId: 'b', text: 'inv-77' }] });
    expect(only(reading([tx({ description: 'ref inv-77', amountMinor: '9900' })]), ctx).suggestion).toEqual({ choice: 'INCOME', reason: null });
  });

  it('income on a Malafat-fed profile is skipped', () => {
    expect(only(reading([tx({ description: 'Client payment', amountMinor: '9900' })]), context({ malafat: true })).suggestion).toEqual({ choice: 'SKIP', reason: 'malafat' });
  });
});

describe('the same purchase (MUT-437’s matcher)', () => {
  const row = tx({ description: 'SUN BAKERY', amountMinor: '-5000', date: '2026-11-10' });
  const link = (c: SuggestCandidate) => only(reading([row]), context({ candidates: [c] }));

  it('links at 3 days apart, and not at 4', () => {
    expect(link(expense({ id: 'e1', occurredOn: '2026-11-07' })).suggestion).toEqual({ choice: 'LINK', reason: 'match', link: { kind: 'expense', id: 'e1' } });
    expect(link(expense({ id: 'e1', occurredOn: '2026-11-13' })).suggestion.choice).toBe('LINK');
    expect(link(expense({ id: 'e1', occurredOn: '2026-11-06' })).suggestion.choice).toBe('EXPENSE');
    expect(link(expense({ id: 'e1', occurredOn: '2026-11-14' })).suggestion.choice).toBe('EXPENSE');
  });

  it('needs the same amount (one minor unit off is another purchase) and the same currency', () => {
    expect(link(expense({ id: 'e1', amountMinor: 5001n })).suggestion.choice).toBe('EXPENSE');
    expect(link(expense({ id: 'e1', amountMinor: 4999n })).suggestion.choice).toBe('EXPENSE');
    expect(link(expense({ id: 'e1', currency: 'USD' })).suggestion.choice).toBe('EXPENSE');
  });

  it('lists every match best first: a similar vendor, then the nearer date', () => {
    const result = only(
      reading([row]),
      context({ candidates: [expense({ id: 'far', occurredOn: '2026-11-08', vendor: 'Sun Bakery' }), expense({ id: 'other', occurredOn: '2026-11-10', vendor: 'Gas station' }), expense({ id: 'near', occurredOn: '2026-11-10', vendor: 'Sun Bakery' })] }),
    );
    expect(result.matches.map((m) => m.id)).toEqual(['near', 'far', 'other']);
    expect(result.matches[0]).toMatchObject({ kind: 'expense', daysApart: 0, vendorMatch: 'similar', reasons: ['currency', 'amount', 'date', 'vendor'], vendor: 'Sun Bakery' });
    expect(result.suggestion.link?.id).toBe('near');
  });

  it('at most five matches are listed', () => {
    const many = Array.from({ length: 8 }, (_, i) => expense({ id: `e${i}` }));
    expect(only(reading([row]), context({ candidates: many })).matches).toHaveLength(5);
  });
});

describe('refunds', () => {
  const back = tx({ description: 'SUN BAKERY REFUND', amountMinor: '5000', date: '2026-11-20' });

  it('money in matching an earlier expense of the same vendor and amount is a negative Expense, with its category', () => {
    const result = only(reading([back]), context({ candidates: [expense({ id: 'e1', occurredOn: '2026-11-10', categoryId: 'cat-food' })] }));
    expect(result.suggestion).toEqual({ choice: 'EXPENSE', reason: 'refund', categoryId: 'cat-food', refundOf: { kind: 'expense', id: 'e1' } });
    expect(result.matches).toMatchObject([{ kind: 'expense', id: 'e1' }]);
  });

  it('on a bank statement another vendor, another amount, or an expense dated after the money came in is an Income', () => {
    expect(only(reading([back]), context({ candidates: [expense({ id: 'e1', vendor: 'Gas station' })] })).suggestion.choice).toBe('INCOME');
    expect(only(reading([back]), context({ candidates: [expense({ id: 'e1', amountMinor: 5001n })] })).suggestion.choice).toBe('INCOME');
    expect(only(reading([back]), context({ candidates: [expense({ id: 'e1', occurredOn: '2026-11-21' })] })).suggestion.choice).toBe('INCOME');
  });

  it('a refund is an Expense even on a Malafat-fed profile', () => {
    expect(only(reading([back]), context({ malafat: true, candidates: [expense({ id: 'e1' })] })).suggestion.reason).toBe('refund');
  });
});

describe('what is skipped', () => {
  it('a row taken from an earlier statement is a duplicate, with that statement’s month, ahead of every other rule', () => {
    const row = tx({ description: 'SUN BAKERY', amountMinor: '-5000' });
    const ctx = context({ priorKeys: new Map([[rowKeyHash(row.rowKey), { statementMonth: '2026-10' }]]), candidates: [expense({ id: 'e1' })] });
    expect(only(reading([row]), ctx)).toMatchObject({ suggestion: { choice: 'SKIP', reason: 'dup', statementMonth: '2026-10' }, matches: [] });
  });

  it('the same row in two statements is a duplicate only in the second one’s check', () => {
    const first = readStatement([englishBankText()]);
    const key = first.transactions[0]!.rowKey;
    const again = readStatement([englishBankText()]);
    expect(again.transactions[0]!.rowKey).toBe(key);
    const ctx = context({ priorKeys: new Map(first.transactions.map((t) => [rowKeyHash(t.rowKey), { statementMonth: '2026-11' }] as const)) });
    expect(suggest(again, ctx).transactions.every((r) => r.suggestion.reason === 'dup')).toBe(true);
    expect(suggest(again, context()).transactions.some((r) => r.suggestion.reason === 'dup')).toBe(false);
  });

  it('a bank row paying a card issuer is the card’s total; a card statement’s own rows are not', () => {
    const pay = tx({ description: 'ISRACARD חיוב כרטיס אשראי', amountMinor: '-474200' });
    expect(only(reading([pay]), context()).suggestion).toEqual({ choice: 'SKIP', reason: 'cardTotal' });
    expect(only(reading([pay], { kind: 'card' }), context()).suggestion.choice).toBe('EXPENSE');
    expect(only(reading([tx({ description: 'Card payment VISA', amountMinor: '-3000' })]), context()).suggestion.reason).toBe('cardTotal');
    expect(only(reading([tx({ description: 'Cardamom Cafe', amountMinor: '-3000' })]), context()).suggestion.choice).toBe('EXPENSE');
  });

  it('a transfer naming another account of the profile, or saying so, is skipped; its own tail is not another account', () => {
    const toOther = tx({ description: 'Transfer to account 2222', amountMinor: '-100000' });
    expect(only(reading([toOther]), context({ ownTails: new Set(['2222']) })).suggestion).toEqual({ choice: 'SKIP', reason: 'own' });
    expect(only(reading([toOther]), context({ ownTails: new Set(['3333']) })).suggestion.choice).toBe('EXPENSE');
    expect(only(reading([toOther]), context({ ownTails: new Set(['1111']) })).suggestion.choice).toBe('EXPENSE');
    expect(only(reading([tx({ description: 'Transfer to account 22225', amountMinor: '-100000' })]), context({ ownTails: new Set(['2222']) })).suggestion.choice).toBe('EXPENSE');
    expect(only(reading([tx({ description: 'העברה בין חשבונות', amountMinor: '100000' })]), context()).suggestion.reason).toBe('own');
  });
});

describe('rows whose sign was not read', () => {
  it('come back suggested SKIP sign, with no matches, and still dedupe on their key', () => {
    const r = readStatement([englishBankText()]);
    expect(r.undecided).toHaveLength(1);
    const key = r.undecided![0]!.rowKey;
    expect(suggest(r, context()).undecided[0]).toMatchObject({ rowKey: key, suggestion: { choice: 'SKIP', reason: 'sign' }, matches: [] });
    const dup = context({ priorKeys: new Map([[rowKeyHash(key), { statementMonth: '2026-10' }]]) });
    expect(suggest(r, dup).undecided[0]!.suggestion.reason).toBe('dup');
  });

  it('a result stored before MUT-792 has none', () => {
    const { undecided: _u, ...old } = reading([]);
    void _u;
    expect(suggest(old, context()).undecided).toEqual([]);
  });
});

describe('helpers', () => {
  it('the row key hash is a SHA-256 hex and never the key', () => {
    expect(rowKeyHash('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(rowKeyHash('abc')).not.toContain('abc');
  });

  it('the dates a reading spans, including undecided rows', () => {
    const r = reading([tx({ description: 'a', amountMinor: '-1', date: '2026-11-10' })], { undecided: [{ page: 1, date: '2026-11-02', description: 'x', amountMinor: '5', currency: 'ILS', rowKey: 'k' }] });
    expect(dateRangeOf(r)).toEqual({ from: '2026-11-02', to: '2026-11-10' });
    expect(dateRangeOf(reading([]))).toBeNull();
  });

  it('a payment’s reference and note are compared folded', () => {
    expect(paymentText('INV-2041', '  Wire  ')).toEqual(['inv-2041', 'wire']);
    expect(paymentText(null, null)).toEqual([]);
  });
});

describe('a To-review receipt is the same purchase (MUT-1831)', () => {
  const row = tx({ description: 'SUN BAKERY', amountMinor: '-5000', date: '2026-11-10' });
  const receipt = (over: Partial<SuggestCandidate> & { id: string }): SuggestCandidate => ({ ...expense(over), kind: 'receipt' });

  it('links to a receipt of the same amount within 3 days, and not at 4', () => {
    const link = (c: SuggestCandidate) => only(reading([row]), context({ candidates: [c] }));
    expect(link(receipt({ id: 'r1', occurredOn: '2026-11-07' })).suggestion).toEqual({ choice: 'LINK', reason: 'match', link: { kind: 'receipt', id: 'r1' } });
    expect(link(receipt({ id: 'r1', occurredOn: '2026-11-07' })).matches[0]).toMatchObject({ kind: 'receipt', id: 'r1', occurredOn: '2026-11-07', vendor: 'Sun Bakery' });
    expect(link(receipt({ id: 'r1', occurredOn: '2026-11-06' })).suggestion.choice).toBe('EXPENSE');
    expect(link(receipt({ id: 'r1', amountMinor: 5001n })).suggestion.choice).toBe('EXPENSE');
  });

  it('an expense wins over a receipt, even a closer one; both are listed, expenses first', () => {
    const result = only(reading([row]), context({ candidates: [receipt({ id: 'r1', occurredOn: '2026-11-10' }), expense({ id: 'e1', occurredOn: '2026-11-08', vendor: 'Other' })] }));
    expect(result.suggestion.link).toEqual({ kind: 'expense', id: 'e1' });
    expect(result.matches.map((m) => `${m.kind}:${m.id}`)).toEqual(['expense:e1', 'receipt:r1']);
  });

  it('a receipt is suggested for one row only: the next row of the same amount gets the next receipt, or none', () => {
    const second = tx({ description: 'SUN BAKERY', amountMinor: '-5000', date: '2026-11-11' });
    const one = suggest(reading([row, second]), context({ candidates: [receipt({ id: 'r1' })] })).transactions;
    expect(one.map((r) => r.suggestion.choice)).toEqual(['LINK', 'EXPENSE']);
    const two = suggest(reading([row, second]), context({ candidates: [receipt({ id: 'r1' }), receipt({ id: 'r2', occurredOn: '2026-11-11' })] })).transactions;
    expect(two.map((r) => r.suggestion.link?.id)).toEqual(['r1', 'r2']);
  });

  it('money in is never a refund of a receipt', () => {
    const back = tx({ description: 'SUN BAKERY', amountMinor: '5000', date: '2026-11-12' });
    expect(only(reading([back]), context({ candidates: [receipt({ id: 'r1' })] })).suggestion.choice).toBe('INCOME');
  });
});

describe('a line that came with its receipt (MUT-2764)', () => {
  const invoice = (value: string, sure = true) => ({ kind: 'INVOICE' as const, value, sure });
  const row = tx({ description: 'SUN BAKERY HAIFA', amountMinor: '-5000' });
  const run = (mine: ReturnType<typeof invoice>[], theirs: ReturnType<typeof invoice>[], over: Partial<SuggestCandidate> = {}) =>
    only(reading([row]), context({ rowNumbers: new Map([[row.rowKey, mine]]), candidates: [expense({ id: 'e1', numbers: theirs, ...over })] }));

  it('links the entry with the same number whatever its amount, and says which number', () => {
    const result = run([invoice('47820')], [invoice('INV-47820')], { amountMinor: 7400n, currency: 'USD' });
    expect(result.suggestion).toMatchObject({ choice: 'LINK', link: { kind: 'expense', id: 'e1' } });
    expect(result.matches).toMatchObject([{ sameNumber: { kind: 'INVOICE', value: '47820' } }]);
  });

  it('does not link two numbers that differ', () => {
    expect(run([invoice('47820')], [invoice('47821')]).suggestion.choice).toBe('EXPENSE');
  });

  it('decides nothing by a number read without confidence, and a plain bank row matches as before', () => {
    expect(run([invoice('47820', false)], [invoice('47821')]).suggestion.choice).toBe('LINK');
    expect(only(reading([row]), context({ candidates: [expense({ id: 'e1', numbers: [invoice('47821')] })] })).suggestion.choice).toBe('LINK');
  });
});
