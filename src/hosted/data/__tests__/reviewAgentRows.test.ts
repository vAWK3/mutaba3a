import { describe, expect, it } from 'vitest';
import { REVIEW_ID, reviewItem } from '../../pages/__tests__/reviewFixtures';
import { agentCount, groupCounts, groupReview, isAgentExpense, isConfirmable, orderReview, reviewPathOf } from '../reviewRows';

/** MUT-2236 (ADR-708, wireframe A): expenses an agent added wait in their own To review group. */
const agent = (n: 1 | 2 | 3 | 4) => reviewItem({ id: `expense:${REVIEW_ID[n]}`, source: 'CLAUDE', kind: 'ENTRY', opens: { kind: 'EXPENSE', id: REVIEW_ID[n] }, categoryId: null });

describe('an agent’s expenses in To review', () => {
  it('are their own group, outside the generic bulk confirm and the drawer’s walk', () => {
    const receipt = reviewItem();
    const question = reviewItem({ id: `invoice:${REVIEW_ID[3]}`, direction: 'UNKNOWN', missing: ['DIRECTION'], opens: { kind: 'INVOICE_COPY', id: REVIEW_ID[3] } });
    const groups = groupReview([agent(2), receipt, question, agent(4)]);
    expect(groups.agent.map((i) => i.id)).toEqual([agent(2).id, agent(4).id]);
    expect(groups.question).toEqual([question]);
    expect(groups.rest).toEqual([receipt]);
    expect(isAgentExpense(agent(2))).toBe(true);
    expect(isAgentExpense(receipt)).toBe(false);
    expect(isConfirmable(agent(2))).toBe(false);
    expect(orderReview([agent(2), receipt]).map((i) => i.id)).toEqual([receipt.id]);
  });

  it('open their expense in the usual drawer', () => {
    expect(reviewPathOf('p1', agent(2))).toEqual({ to: '/p/p1/expenses', search: { expense: REVIEW_ID[2] } });
  });

  it('count apart from the expenses group on Home', () => {
    const counts = { total: 5, unknownDirection: 0, byDirection: { IN: 1, OUT: 4 }, fromAgent: 3 };
    expect(agentCount(counts)).toBe(3);
    expect(groupCounts(counts)).toMatchObject({ expenses: 1, income: 1 });
    expect(agentCount({ total: 1, unknownDirection: 0, byDirection: { IN: 0, OUT: 1 } })).toBe(0);
  });
});
