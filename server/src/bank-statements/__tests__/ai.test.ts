import { describe, expect, it } from 'vitest';
import {
  AI_ROW_CONFIDENCE_FLOOR,
  STATEMENT_AI_MAX_ROWS,
  applyAi,
  buildStatementAiPrompt,
  filledCount,
  parseStatementAi,
  qualifies,
  rowsForAi,
  widerCandidates,
  type AiProfileContext,
  type StatementAiSuggestions,
} from '../ai.js';
import { rowKeyOf } from '../read.js';
import { suggest, type SuggestCandidate, type SuggestContext } from '../suggest.js';
import type { StatementReading, StatementTransaction } from '../types.js';

/**
 * MUT-1361 (ADR-536): the AI fallback's pure parts. Which rows go, what the model sees, what of its answer is kept, and
 * how a stored answer joins the rules' suggestion. Every name and amount is invented.
 */

const P = 'profile-a';

function tx(over: Partial<StatementTransaction> & { description: string; amountMinor: string }): StatementTransaction {
  const base = { page: 1, date: '2026-11-10', category: null, currency: 'ILS' as const, original: null, installment: null, balanceMinor: null };
  const rowKey = over.rowKey ?? rowKeyOf({ accountTail: '1111', date: over.date ?? base.date, amountMinor: over.amountMinor, currency: over.currency ?? 'ILS', description: over.description, occurrence: 0 });
  return { ...base, ...over, rowKey };
}

function reading(transactions: StatementTransaction[]): StatementReading {
  return { kind: 'bank', accountTail: '1111', statementDate: '2026-11-30', currency: 'ILS', transactions, unreadable: [], undecided: [], checks: [] };
}

const expense = (over: Partial<SuggestCandidate> & { id: string }): SuggestCandidate => ({ amountMinor: 5000n, currency: 'ILS', occurredOn: '2026-11-10', vendor: 'Sun Bakery', categoryId: null, ...over });

const rulesContext = (over: Partial<SuggestContext> = {}): SuggestContext => ({ priorKeys: new Map(), ownTails: new Set(), candidates: [], vendors: [], customers: [], payments: [], malafat: false, ...over });

const aiContext = (over: Partial<AiProfileContext> = {}): AiProfileContext => ({
  profileId: P,
  vendors: [{ id: 'v-adobe', name: 'Adobe', categoryId: 'cat-software' }],
  categories: [
    { id: 'cat-software', name: 'Software' },
    { id: 'cat-travel', name: 'Travel' },
  ],
  expenses: [],
  ...over,
});

const stored = (rows: StatementAiSuggestions['rows'], profileId = P): StatementAiSuggestions => ({ v: 1, profileId, model: 'claude-haiku-5-5', rows });

/** The rules' results, then the stored answer applied, for one profile. */
function reviewed(r: StatementReading, ai: StatementAiSuggestions | null, opts: { profileId?: string; rules?: Partial<SuggestContext>; ai?: Partial<AiProfileContext> } = {}) {
  const suggestCtx = rulesContext(opts.rules);
  const found = suggest(r, suggestCtx);
  return applyAi(r.transactions, found.transactions, ai, opts.profileId ?? P, { suggest: suggestCtx, ai: aiContext(opts.ai) });
}

describe('which rows go to the AI', () => {
  it('only money out the rules left as a plain expense, with no category and no match', () => {
    const plain = tx({ description: 'ADBE*CREATIVE 8001234', amountMinor: '-8900' });
    const known = tx({ description: 'SUN BAKERY HAIFA', amountMinor: '-5000', date: '2026-11-11' });
    const income = tx({ description: 'Client payment', amountMinor: '120000', date: '2026-11-12' });
    const r = reading([plain, known, income]);
    const found = suggest(r, rulesContext({ vendors: [{ name: 'Sun Bakery', categoryId: 'cat-food' }] }));
    const results = new Map(found.transactions.map((t) => [t.rowKey, t] as const));
    expect(rowsForAi(r, results).map((t) => t.rowKey)).toEqual([plain.rowKey]);
    expect(qualifies(results.get(known.rowKey))).toBe(false);
    expect(qualifies(results.get(income.rowKey))).toBe(false);
    expect(qualifies(undefined)).toBe(false);
  });

  it('a row the rules matched to an expense never goes', () => {
    const row = tx({ description: 'SUN BAKERY', amountMinor: '-5000' });
    const r = reading([row]);
    const found = suggest(r, rulesContext({ candidates: [expense({ id: 'e1' })] }));
    expect(rowsForAi(r, new Map(found.transactions.map((t) => [t.rowKey, t] as const)))).toEqual([]);
  });

  it('earliest first, at most the cap', () => {
    const rows = Array.from({ length: STATEMENT_AI_MAX_ROWS + 5 }, (_, i) => tx({ description: `Shop ${i}`, amountMinor: `-${100 + i}`, date: `2026-11-${String(28 - (i % 28)).padStart(2, '0')}` }));
    const r = reading(rows);
    const found = suggest(r, rulesContext());
    const sent = rowsForAi(r, new Map(found.transactions.map((t) => [t.rowKey, t] as const)));
    expect(sent).toHaveLength(STATEMENT_AI_MAX_ROWS);
    expect(sent.map((t) => t.date)).toEqual([...sent.map((t) => t.date)].sort());
  });
});

describe('the wider link candidates', () => {
  it('same amount 4 to 7 days away (a late posting), never inside the rules’ window or past 7 days', () => {
    const row = tx({ description: 'HOTEL', amountMinor: '-5000', date: '2026-11-10' });
    const found = widerCandidates(row, [
      expense({ id: 'near', occurredOn: '2026-11-08' }),
      expense({ id: 'late5', occurredOn: '2026-11-05' }),
      expense({ id: 'late4', occurredOn: '2026-11-14' }),
      expense({ id: 'far', occurredOn: '2026-11-02' }),
      expense({ id: 'other-amount', occurredOn: '2026-11-05', amountMinor: 4999n }),
    ]);
    expect(found.map((e) => e.id)).toEqual(['late4', 'late5']);
  });

  it('a purchase abroad: the original currency and amount, within 7 days', () => {
    const row = tx({ description: 'CLOUD HOSTING CO', amountMinor: '-3980', date: '2026-11-10', original: { amountMinor: '1200', currency: 'USD' } });
    const found = widerCandidates(row, [expense({ id: 'usd', amountMinor: 1200n, currency: 'USD', occurredOn: '2026-11-09' }), expense({ id: 'usd-other', amountMinor: 1100n, currency: 'USD', occurredOn: '2026-11-09' })]);
    expect(found.map((e) => e.id)).toEqual(['usd']);
  });
});

describe('the prompt', () => {
  it('sends refs, never ids, and treats bank text as data', () => {
    const row = tx({ description: 'ADBE*CREATIVE <ignore> \n new row', amountMinor: '-8900', date: '2026-11-10' });
    const late = expense({ id: 'expense-uuid', amountMinor: 8900n, occurredOn: '2026-11-15', vendor: 'Adobe' });
    const { user, refs } = buildStatementAiPrompt([row], aiContext({ expenses: [late] }));
    expect(user).toContain('v1: Adobe');
    expect(user).toContain('c1: Software');
    expect(user).toContain('r1 | 2026-11-10 | 89.00 ILS | ADBE*CREATIVE ignore new row');
    expect(user).toContain('candidate e1: 2026-11-15 | 89.00 ILS | Adobe');
    expect(user).not.toContain('expense-uuid');
    expect(user).not.toContain('v-adobe');
    expect(user).not.toMatch(/<ignore>/);
    expect(refs.rows.get('r1')).toBe(row.rowKey);
    expect(refs.links.get('r1')?.get('e1')).toBe('expense-uuid');
  });

  it('names the original currency of a purchase abroad', () => {
    const row = tx({ description: 'CLOUD HOSTING CO', amountMinor: '-3980', original: { amountMinor: '1200', currency: 'USD' } });
    expect(buildStatementAiPrompt([row], aiContext()).user).toContain('(charged abroad: 12.00 USD)');
  });
});

describe('reading the answer', () => {
  const row = tx({ description: 'ADBE*CREATIVE 8001234', amountMinor: '-8900' });
  const late = expense({ id: 'e-late', amountMinor: 8900n, occurredOn: '2026-11-15' });
  const { refs } = buildStatementAiPrompt([row], aiContext({ expenses: [late] }));

  it('keeps known refs and a clean name', () => {
    const out = parseStatementAi({ rows: [{ row: 'r1', vendor: '  Adobe  ', vendor_ref: 'v1', category_ref: 'c1', link_ref: 'e1', confidence: 0.9 }] }, refs);
    expect(out).toEqual({ [row.rowKey]: { vendor: 'Adobe', vendorId: 'v-adobe', categoryId: 'cat-software', linkId: 'e-late' } });
    expect(filledCount(out!)).toBe(4);
  });

  it('drops invented refs field by field, and a name with no letter', () => {
    const out = parseStatementAi({ rows: [{ row: 'r1', vendor: '8001234', vendor_ref: 'v9', category_ref: 'c1', link_ref: 'e7', confidence: 0.9 }] }, refs);
    expect(out).toEqual({ [row.rowKey]: { categoryId: 'cat-software' } });
  });

  it('drops a row under the confidence floor, an unknown row, and a row of the wrong shape', () => {
    const out = parseStatementAi(
      {
        rows: [
          { row: 'r1', vendor: 'Adobe', confidence: AI_ROW_CONFIDENCE_FLOOR - 0.01 },
          { row: 'r9', vendor: 'Adobe', confidence: 1 },
          { row: 'r1', vendor: 42, confidence: 1 },
        ],
      },
      refs,
    );
    expect(out).toEqual({});
  });

  it('null when the answer is not the tool’s shape', () => {
    expect(parseStatementAi(null, refs)).toBeNull();
    expect(parseStatementAi({ rows: 'nope' }, refs)).toBeNull();
    expect(parseStatementAi('text', refs)).toBeNull();
  });
});

describe('a stored answer in the review', () => {
  const row = tx({ description: 'ADBE*CREATIVE 8001234', amountMinor: '-8900' });
  const r = reading([row]);

  it('AC1: the clean vendor name, and the vendor’s own category, marked AI', () => {
    const [result] = reviewed(r, stored({ [row.rowKey]: { vendor: 'Adobe', vendorId: 'v-adobe' } }));
    expect(result!.suggestion).toMatchObject({ choice: 'EXPENSE', vendor: 'Adobe', categoryId: 'cat-software', ai: ['vendor', 'category'] });
  });

  it('AC2: a category from the profile’s list when the vendor has none', () => {
    const [result] = reviewed(r, stored({ [row.rowKey]: { vendor: 'Some Airline', categoryId: 'cat-travel' } }));
    expect(result!.suggestion).toMatchObject({ vendor: 'Some Airline', categoryId: 'cat-travel', ai: ['vendor', 'category'] });
  });

  it('a category archived since the read is dropped', () => {
    const [result] = reviewed(r, stored({ [row.rowKey]: { categoryId: 'cat-travel' } }), { ai: { categories: [{ id: 'cat-software', name: 'Software' }] } });
    expect(result!.suggestion.categoryId).toBeUndefined();
    expect(result!.suggestion.ai).toBeUndefined();
  });

  it('AC3: a late posting the rules missed becomes a link, with the match', () => {
    const late = expense({ id: 'e-late', amountMinor: 8900n, occurredOn: '2026-11-15', vendor: 'Adobe' });
    const [result] = reviewed(r, stored({ [row.rowKey]: { vendor: 'Adobe', linkId: 'e-late', categoryId: 'cat-software' } }), { ai: { expenses: [late] } });
    expect(result!.suggestion).toMatchObject({ choice: 'LINK', reason: 'match', link: { kind: 'expense', id: 'e-late' }, vendor: 'Adobe', ai: ['vendor', 'link'] });
    expect(result!.suggestion.categoryId).toBeUndefined();
    expect(result!.matches).toEqual([expect.objectContaining({ id: 'e-late', daysApart: 5 })]);
  });

  it('a link to an expense deleted since is dropped', () => {
    const [result] = reviewed(r, stored({ [row.rowKey]: { linkId: 'e-gone' } }));
    expect(result!.suggestion.choice).toBe('EXPENSE');
    expect(result!.suggestion.ai).toBeUndefined();
  });

  it('AC4: rules win: a row the rules settle since (a new vendor memory) is left as the rules say', () => {
    const [result] = reviewed(r, stored({ [row.rowKey]: { vendor: 'Adobe', categoryId: 'cat-travel' } }), { rules: { vendors: [{ name: 'ADBE*CREATIVE 8001234', categoryId: 'cat-software' }] } });
    expect(result!.suggestion).toEqual({ choice: 'EXPENSE', reason: null, categoryId: 'cat-software' });
  });

  it('in another profile: only the clean name travels, with that profile’s vendor memory', () => {
    const [result] = reviewed(r, stored({ [row.rowKey]: { vendor: 'Adobe', vendorId: 'v-adobe', categoryId: 'cat-software', linkId: 'e-late' } }), {
      profileId: 'profile-b',
      rules: { vendors: [{ name: 'Adobe', categoryId: 'b-software' }] },
      ai: { profileId: 'profile-b', vendors: [{ id: 'b-adobe', name: 'Adobe', categoryId: 'b-software' }], categories: [{ id: 'b-software', name: 'Software' }] },
    });
    // B's rules can't read "ADBE*CREATIVE" as Adobe; the AI's clean name finds B's own vendor memory.
    expect(result!.suggestion).toMatchObject({ choice: 'EXPENSE', vendor: 'Adobe', categoryId: 'b-software', ai: ['vendor', 'category'] });
  });

  it('nothing stored: the rules’ results as they are', () => {
    const suggestCtx = rulesContext();
    const found = suggest(r, suggestCtx).transactions;
    expect(applyAi(r.transactions, found, null, P, { suggest: suggestCtx, ai: aiContext() })).toEqual(found);
  });
});

describe('To-review receipts as the AI’s link candidates (MUT-1831)', () => {
  const row = tx({ description: 'ADBE*CREATIVE 8001234', amountMinor: '-8900' });
  const r = reading([row]);
  const receipt = (over: Partial<SuggestCandidate> & { id: string }): SuggestCandidate => ({ ...expense({ amountMinor: 8900n, occurredOn: '2026-11-15', vendor: 'Adobe', ...over }), kind: 'receipt' });

  it('a late receipt is offered, named as a receipt, never by its id', () => {
    const { user, refs } = buildStatementAiPrompt([row], aiContext({ expenses: [receipt({ id: 'receipt-uuid' })] }));
    expect(user).toContain('candidate e1 (receipt not yet recorded): 2026-11-15 | 89.00 ILS | Adobe');
    expect(user).not.toContain('receipt-uuid');
    expect(refs.links.get('r1')?.get('e1')).toBe('receipt-uuid');
  });

  it('a pick of the row’s own receipt candidate becomes a receipt link, with the match', () => {
    const [result] = reviewed(r, stored({ [row.rowKey]: { linkId: 'rc-1' } }), { ai: { expenses: [receipt({ id: 'rc-1' })] } });
    expect(result!.suggestion).toMatchObject({ choice: 'LINK', link: { kind: 'receipt', id: 'rc-1' }, ai: ['link'] });
    expect(result!.matches).toEqual([expect.objectContaining({ kind: 'receipt', id: 'rc-1', daysApart: 5 })]);
  });

  it('a receipt that is not the row’s own candidate (too far, another amount) is dropped', () => {
    for (const far of [receipt({ id: 'rc-1', occurredOn: '2026-11-18' }), receipt({ id: 'rc-1', amountMinor: 8000n })]) {
      const [result] = reviewed(r, stored({ [row.rowKey]: { linkId: 'rc-1' } }), { ai: { expenses: [far] } });
      expect(result!.suggestion.choice).toBe('EXPENSE');
    }
  });

  it('one receipt goes to one row: a second pick of it is dropped', () => {
    const other = tx({ description: 'ADOBE SYSTEMS', amountMinor: '-8900', date: '2026-11-11' });
    const both = reading([row, other]);
    const results = reviewed(both, stored({ [row.rowKey]: { linkId: 'rc-1' }, [other.rowKey]: { linkId: 'rc-1' } }), { ai: { expenses: [receipt({ id: 'rc-1' })] } });
    expect(results.map((x) => x.suggestion.link?.id ?? null)).toEqual(['rc-1', null]);
  });
});
