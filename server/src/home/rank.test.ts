import { describe, expect, it } from 'vitest';
import { MAX_CARDS, MAX_PER_TYPE, rankHome } from './rank.js';
import type { HomeCandidate } from './types.js';

const TODAY = '2026-12-16';
const card = (over: Partial<HomeCandidate> & Pick<HomeCandidate, 'type' | 'urgency'>): HomeCandidate => ({ id: `${over.type}:${over.subject?.id ?? over.dueOn ?? 'x'}`, target: { route: 'issue', params: {} }, ...over });

describe('rankHome (MUT-2043)', () => {
  it('orders overdue, then due, then open; nudges never beside real cards', () => {
    const out = rankHome(
      [
        card({ type: 'books_check', urgency: 'open', count: 2 }),
        card({ type: 'bill_due', urgency: 'due', dueOn: '2026-12-20', subject: { kind: 'bill', id: 'b1' } }),
        card({ type: 'overdue_owed', urgency: 'overdue', dueOn: '2026-12-01', subject: { kind: 'customer', id: 'c1', name: 'Rami' } }),
        card({ type: 'nudge_first_receipt', urgency: 'nudge' }),
      ],
      TODAY,
    );
    expect(out.cards.map((c) => c.type)).toEqual(['overdue_owed', 'bill_due', 'books_check']);
    expect(out.cards.map((c) => c.rank)).toEqual([1, 2, 3]);
  });

  it('within overdue the most days late first; within due the soonest first', () => {
    const out = rankHome(
      [
        card({ type: 'overdue_owed', urgency: 'overdue', dueOn: '2026-12-10', subject: { kind: 'customer', id: 'a' } }),
        card({ type: 'bill_due', urgency: 'overdue', dueOn: '2026-11-01', subject: { kind: 'bill', id: 'b' } }),
        card({ type: 'bill_due', urgency: 'due', dueOn: '2026-12-22', subject: { kind: 'bill', id: 'c' } }),
        card({ type: 'cheque_to_clear', urgency: 'due', dueOn: '2026-12-18', subject: { kind: 'cheque', id: 'd' } }),
      ],
      TODAY,
    );
    expect(out.cards.map((c) => c.subject?.id)).toEqual(['b', 'a', 'd', 'c']);
  });

  it('ties go by the fixed type order (accountant request right after VAT), then the subject name', () => {
    const out = rankHome(
      [
        card({ type: 'to_issue', urgency: 'open', subject: { kind: 'customer', id: 'z', name: 'Zeina' } }),
        card({ type: 'to_issue', urgency: 'open', subject: { kind: 'customer', id: 'a', name: 'Amal' } }),
        card({ type: 'accountant_request', urgency: 'open', subject: { kind: 'period', id: 'p' } }),
        card({ type: 'vat_period_due', urgency: 'open', subject: { kind: 'period', id: 'v' } }),
        card({ type: 'business_details_missing', urgency: 'open' }),
      ],
      TODAY,
    );
    expect(out.cards.map((c) => c.type)).toEqual(['vat_period_due', 'accountant_request', 'business_details_missing', 'to_issue', 'to_issue']);
    expect(out.cards.slice(3).map((c) => c.subject?.name)).toEqual(['Amal', 'Zeina']);
  });

  it(`keeps ${MAX_PER_TYPE} cards per type and counts the rest in overflow`, () => {
    const many = ['a', 'b', 'c', 'd', 'e'].map((id) => card({ type: 'to_issue', urgency: 'open', subject: { kind: 'customer', id, name: id } }));
    const out = rankHome(many, TODAY);
    expect(out.cards).toHaveLength(MAX_PER_TYPE);
    expect(out.overflow).toEqual({ to_issue: 2 });
  });

  it(`keeps at most ${MAX_CARDS} cards; the cut ones count in their type's overflow`, () => {
    const types = ['vat_period_due', 'accountant_request', 'business_details_missing', 'to_issue', 'overdue_owed', 'needs_receipt', 'cheque_to_clear', 'cheque_received_to_clear', 'bill_due', 'books_check'] as const;
    const out = rankHome(types.map((type) => card({ type, urgency: 'open' })), TODAY);
    expect(out.cards).toHaveLength(MAX_CARDS);
    expect(out.overflow).toEqual({ bill_due: 1, books_check: 1 });
  });

  it('shows nudges, in their fixed order, only when nothing else is waiting', () => {
    const out = rankHome([card({ type: 'nudge_first_receipt', urgency: 'nudge' }), card({ type: 'nudge_business_details', urgency: 'nudge' }), card({ type: 'nudge_first_document', urgency: 'nudge' })], TODAY);
    expect(out.cards.map((c) => c.type)).toEqual(['nudge_business_details', 'nudge_first_document', 'nudge_first_receipt']);
    expect(out.overflow).toEqual({});
  });

  it('is deterministic whatever the input order', () => {
    const input = [
      card({ type: 'bill_due', urgency: 'due', dueOn: '2026-12-20', subject: { kind: 'bill', id: 'b1', name: 'Same' } }),
      card({ type: 'bill_due', urgency: 'due', dueOn: '2026-12-20', subject: { kind: 'bill', id: 'b2', name: 'Same' } }),
      card({ type: 'needs_receipt', urgency: 'open', count: 3 }),
    ];
    const a = rankHome(input, TODAY);
    const b = rankHome([...input].reverse(), TODAY);
    expect(b).toEqual(a);
  });

  it('nothing in, nothing out', () => {
    expect(rankHome([], TODAY)).toEqual({ cards: [], overflow: {} });
  });
});
