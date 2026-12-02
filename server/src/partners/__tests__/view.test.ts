import { describe, expect, it } from 'vitest';
import type { PaymentFacts } from '../../repositories/ports.js';
import { partnerClientStatusOf, partnerCountsOf, sortNamed, type PartnerNamedClient } from '../view.js';

/** MUT-583: the Partner tab's per-person status and counts, the same derivation as the MUT-581 report. */
const NOW = new Date('2026-12-02T09:00:00Z');
const facts = (over: Partial<PaymentFacts> = {}): PaymentFacts => ({
  userId: 'u',
  startedAt: new Date('2026-11-01T00:00:00Z'),
  firstPaidAt: null,
  secondPaidAt: null,
  payments: 0,
  revenue: [],
  refunded: false,
  activeSubscription: false,
  trialing: false,
  lastEndedAt: null,
  ...over,
});
const PAID = new Date('2026-11-05T00:00:00Z');

describe('MUT-583 partner view', () => {
  it('status: paying beats trial beats stopped; never paid is signed up', () => {
    expect(partnerClientStatusOf(facts({ activeSubscription: true, trialing: true, firstPaidAt: PAID }))).toBe('paying');
    expect(partnerClientStatusOf(facts({ trialing: true }))).toBe('inTrial');
    expect(partnerClientStatusOf(facts({ firstPaidAt: PAID, payments: 1, lastEndedAt: NOW }))).toBe('stopped');
    expect(partnerClientStatusOf(facts())).toBe('signedUp');
  });

  it('counts: five numbers, no amounts', () => {
    const counts = partnerCountsOf([facts({ activeSubscription: true, firstPaidAt: PAID, payments: 1, revenue: [{ currency: 'ILS', amount: 3900 }] }), facts({ trialing: true }), facts({ firstPaidAt: PAID, payments: 1 }), facts()], NOW);
    expect(counts).toEqual({ signedUp: 4, inTrial: 1, payingNow: 1, everPaid: 2, stopped: 1 });
  });

  it('named rows sort Paying, In trial, Signed up, Stopped, then newest', () => {
    const row = (profileId: string, status: PartnerNamedClient['status'], joinedAt: string): PartnerNamedClient => ({ profileId, name: profileId, status, everPaid: false, joinedAt });
    const sorted = sortNamed([row('a', 'stopped', '2026-11-03T00:00:00.000Z'), row('b', 'signedUp', '2026-11-01T00:00:00.000Z'), row('c', 'signedUp', '2026-11-02T00:00:00.000Z'), row('d', 'paying', '2026-10-01T00:00:00.000Z'), row('e', 'inTrial', '2026-11-04T00:00:00.000Z')]);
    expect(sorted.map((r) => r.profileId)).toEqual(['d', 'e', 'c', 'b', 'a']);
  });
});
