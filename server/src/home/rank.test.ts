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
    expect(out.cards.map((c) => c.type)).toEqual(['bill_due', 'overdue_owed', 'books_check']);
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
    expect(out.cards.map((c) => c.subject?.id)).toEqual(['b', 'd', 'c', 'a']);
  });

  it('an overdue tax filing first, then other deadlines, then late clients, most days late first (MUT-2405)', () => {
    const out = rankHome(
      [
        card({ type: 'overdue_owed', urgency: 'overdue', dueOn: '2026-08-01', subject: { kind: 'customer', id: 'c1' } }),
        card({ type: 'bill_due', urgency: 'due', dueOn: '2026-12-20', subject: { kind: 'bill', id: 'b' } }),
        card({ type: 'vat_period_due', urgency: 'overdue', dueOn: '2026-12-15', subject: { kind: 'period', id: 'v' } }),
        card({ type: 'overdue_owed', urgency: 'overdue', dueOn: '2026-10-01', subject: { kind: 'customer', id: 'c2' } }),
        card({ type: 'accountant_request', urgency: 'open', subject: { kind: 'period', id: 'p' } }),
      ],
      TODAY,
    );
    expect(out.cards.map((c) => c.subject?.id)).toEqual(['v', 'b', 'c1', 'c2', 'p']);
  });

  it('lists every late client, without taking a slot from the other cards (MUT-2405)', () => {
    const late = Array.from({ length: 12 }, (_, i) => card({ type: 'overdue_owed', urgency: 'overdue', dueOn: '2026-12-01', subject: { kind: 'customer', id: `c${i}` } }));
    const out = rankHome([...late, card({ type: 'books_check', urgency: 'open', count: 1 })], TODAY);
    expect(out.cards).toHaveLength(13);
    expect(out.cards.at(-1)?.type).toBe('books_check');
    expect(out.overflow).toEqual({});
  });

  it('a customer on a collection card has no late card beside it (MUT-2405)', () => {
    const out = rankHome(
      [
        card({ type: 'collection_steps_due', urgency: 'due', dueOn: TODAY, items: [{ customerId: 'c1' } as never] }),
        card({ type: 'collection_case_ready', urgency: 'open', subject: { kind: 'customer', id: 'c2' } }),
        card({ type: 'overdue_owed', urgency: 'overdue', dueOn: '2026-12-01', subject: { kind: 'customer', id: 'c1' } }),
        card({ type: 'overdue_owed', urgency: 'overdue', dueOn: '2026-12-01', subject: { kind: 'customer', id: 'c2' } }),
        card({ type: 'overdue_owed', urgency: 'overdue', dueOn: '2026-12-01', subject: { kind: 'customer', id: 'c3' } }),
      ],
      TODAY,
    );
    expect(out.cards.map((c) => c.id)).toEqual(['overdue_owed:c3', 'collection_steps_due:2026-12-16', 'collection_case_ready:c2']);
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
    expect(out.cards).toHaveLength(MAX_CARDS + 1);
    expect(out.overflow).toEqual({ books_check: 1 });
  });

  it('the three groups of MUT-2414 sort last among the open cards, so they never push out one that showed before', () => {
    const eight = ['accountant_request', 'business_details_missing', 'to_issue', 'needs_receipt', 'cheque_to_clear', 'cheque_received_to_clear', 'bill_due', 'books_check'] as const;
    const added = ['clients_no_tax_id', 'month_not_closed', 'expenses_to_approve'] as const;
    const out = rankHome([...added, ...eight].map((type) => card({ type, urgency: 'open' })), TODAY);
    expect(out.cards.map((c) => c.type)).toEqual([...eight]);
    expect(out.overflow).toEqual({ expenses_to_approve: 1, month_not_closed: 1, clients_no_tax_id: 1 });
    expect(rankHome(added.map((type) => card({ type, urgency: 'open' })), TODAY).cards.map((c) => c.type)).toEqual(['expenses_to_approve', 'month_not_closed', 'clients_no_tax_id']);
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
