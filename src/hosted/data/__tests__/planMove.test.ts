import { describe, expect, it } from 'vitest';
import type { BillingEntitlement, BillingOverview, Me } from '../../api/client';
import { planMoveOf, type PlanMove } from '../planMove';

/** MUT-2607: the one rule behind every way into a plan screen. */

const NOW = new Date('2026-12-25T10:00:00.000Z');
const LATER = '2027-01-25T00:00:00.000Z';
const entitlement = (source: string, over: Partial<BillingEntitlement> = {}) => ({ state: 'ACTIVE', source, tier: 'BUSINESS', until: null, ...over }) as BillingEntitlement;
const account = (billing: BillingEntitlement) => ({ profiles: [{ id: 'p1', name: 'Studio', billing }] }) as unknown as Pick<Me, 'profiles'>;

function overview(over: Partial<BillingOverview> = {}): BillingOverview {
  return {
    configured: true,
    catalog: { ILS: { month: 3900, year: 39000 }, USD: null },
    subscription: null,
    trial: null,
    coveredProfileIds: ['p1'],
    currentPlan: 'business',
    planChange: { canUpgradeTo: [], canDowngradeTo: [] },
    ...over,
  } as BillingOverview;
}

const subscription = (status: string) => ({ status, interval: 'month', currentPeriodEnd: LATER, cancelAtPeriodEnd: false, pause: null }) as unknown as BillingOverview['subscription'];

describe('planMoveOf', () => {
  it.each<[string, BillingOverview, BillingEntitlement, PlanMove]>([
    ['a subscriber with somewhere to move', overview({ subscription: subscription('active'), planChange: { canUpgradeTo: ['firm'], canDowngradeTo: ['solo', 'starter'] } }), entitlement('STRIPE'), 'change'],
    ['a grant with no end', overview(), entitlement('OPERATOR'), 'included'],
    ['covered by Malafat', overview({ currentPlan: null }), entitlement('MALAFAT'), 'included'],
    ['a grant that ends', overview(), entitlement('OPERATOR', { until: LATER }), 'subscribe'],
    ['a grant that ends, nothing on sale', overview({ configured: false }), entitlement('OPERATOR', { until: LATER }), 'none'],
    ['Starter', overview({ currentPlan: 'starter' }), entitlement('STARTER', { tier: 'STARTER' as never }), 'subscribe'],
    ['a past-due subscriber', overview({ subscription: subscription('past_due') }), entitlement('STRIPE'), 'none'],
    ['a subscriber with a change scheduled', overview({ subscription: subscription('active') }), entitlement('STRIPE'), 'none'],
  ])('%s', (_case, billing, own, move) => {
    expect(planMoveOf(billing, account(own), NOW)).toBe(move);
  });
});
