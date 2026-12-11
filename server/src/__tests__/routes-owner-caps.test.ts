import { describe, expect, it } from 'vitest';
import { ownerCapForPlan } from '../billing/owner-cap.js';
import { PLAN_LIMITS } from '../billing/plans.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { BillingTierRecord } from '../repositories/ports.js';
import { accountantHarness, businessOf, idem, json, person, read, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-704 (amends ADR-163, ADR-387): a business's owner seats follow its creator's plan: the creator plus the plan's
 * `partners` (Starter and Solo none, Business and Firm two), with PAID_BUSINESS_CAPS on. Off, or with no plan row, the
 * legacy three. Only a new invite is checked; owners already there stay.
 */

function harness(options: { paidBusinessCaps?: boolean } = {}) {
  return accountantHarness({ ownerInvites: true, store: new MemoryLedgerStore({ starterPlan: true, paidBusinessCaps: options.paidBusinessCaps ?? true }) });
}

let seq = 0;
async function subscribe(h: AccountantHarness, userId: string, tier: BillingTierRecord): Promise<void> {
  const customer = `cus_cap_${++seq}`;
  await h.store.billing.saveAccount({ stripeCustomerId: customer, userId, country: 'IL', currency: 'ILS', at: T0, linkAudit: [] });
  await h.store.billing.saveSubscription({
    stripeCustomerId: customer, stripeSubscriptionId: `sub_cap_${seq}`, tier, organizationId: null, status: 'active', currentPeriodEnd: new Date(T0.getTime() + 20 * 86_400_000), cancelAtPeriodEnd: false,
    priceLookupKey: `${tier.toLowerCase()}_list_monthly_ils`, founderUntil: null, offerId: null, stripeUpdatedAt: T0, at: T0, audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
  });
}

const invite = (h: AccountantHarness, by: Person, profileId: string, email: string) =>
  h.app.request(`/v1/profiles/${profileId}/owner-invites`, json({ email }, { ...by.auth, ...idem() }));
const profileIn = async (h: AccountantHarness, p: Person, id: string): Promise<Loose> => (await read(await h.app.request('/v1/me', { headers: p.auth }))).profiles.find((x: Loose) => x.id === id);

async function owner(h: AccountantHarness, tier: BillingTierRecord | null) {
  const o = await person(h);
  if (tier) await subscribe(h, o.userId, tier);
  return { o, profileId: await businessOf(h, o, 'Studio') };
}

describe('the cap by plan', () => {
  it('Starter and Solo: the owner alone, so an invite is refused with the move-up offer', async () => {
    for (const [tier, next] of [[null, 'solo'], ['SOLO', 'business']] as const) {
      const h = harness();
      const { o, profileId } = await owner(h, tier);
      expect((await profileIn(h, o, profileId)).ownerLimit).toBe(1);
      const res = await invite(h, o, profileId, 'a@studio.ps');
      expect(res.status, String(tier)).toBe(409);
      expect((await read(res)).error.details).toEqual({ reason: 'OWNER_LIMIT', limit: 1, plan: tier ? 'solo' : 'starter', nextPlan: next });
      expect(h.transport.list({ to: 'a@studio.ps' })).toEqual([]);
    }
  });

  // MUT-959 (B4): Business 2 co-owners, Firm 3.
  it.each([['BUSINESS', 2], ['FIRM', 3]] as const)('%s: its partners at cap − 1, at the cap, and one over', async (tier, partners) => {
    const h = harness();
    const { o, profileId } = await owner(h, tier);
    expect((await profileIn(h, o, profileId)).ownerLimit).toBe(partners + 1);
    for (let i = 0; i < partners; i += 1) expect((await invite(h, o, profileId, `p${i}@studio.ps`)).status).toBe(201);
    const over = await invite(h, o, profileId, 'over@studio.ps');
    expect(over.status).toBe(409);
    expect((await read(over)).error.details).toMatchObject({ reason: 'OWNER_LIMIT', limit: partners + 1, plan: tier.toLowerCase() });
  });

  // MUT-1722 (ADR-512 B7): a Malafat-covered profile takes Firm's co-owners, whatever its creator's own plan.
  it('a Malafat-connected profile of a Starter creator has Firm’s 3 co-owners', async () => {
    const h = harness();
    const { o, profileId } = await owner(h, null);
    await h.store.integrations.connect({ organizationId: profileId, provider: 'MALAFAT', externalTenantId: `t-1722-${++seq}`, displayName: 'Firm', connectedByApiKeyId: null, at: T0 } as Loose);
    expect((await profileIn(h, o, profileId)).ownerLimit).toBe(4);
    for (let i = 0; i < 3; i += 1) expect((await invite(h, o, profileId, `m${i}@studio.ps`)).status).toBe(201);
    const over = await invite(h, o, profileId, 'over@studio.ps');
    expect((await read(over)).error.details).toMatchObject({ reason: 'OWNER_LIMIT', limit: 4, plan: 'malafat' });
  });

  it('with PAID_BUSINESS_CAPS off, every plan keeps the legacy three and no plan is named', async () => {
    const h = harness({ paidBusinessCaps: false });
    const { o, profileId } = await owner(h, 'SOLO');
    expect((await profileIn(h, o, profileId)).ownerLimit).toBe(3);
    expect((await invite(h, o, profileId, 'a@studio.ps')).status).toBe(201);
    expect((await invite(h, o, profileId, 'b@studio.ps')).status).toBe(201);
    const full = await invite(h, o, profileId, 'c@studio.ps');
    expect((await read(full)).error.details).toEqual({ reason: 'OWNER_LIMIT', limit: 3 });
  });

  it('legacy Freelancer has no plan row: the legacy three', async () => {
    const h = harness();
    const { o, profileId } = await owner(h, 'FREELANCER');
    expect((await profileIn(h, o, profileId)).ownerLimit).toBe(3);
    expect((await invite(h, o, profileId, 'a@studio.ps')).status).toBe(201);
  });

  it('an operator’s change to Business’s partners applies to the next invite', async () => {
    const h = harness();
    const { o, profileId } = await owner(h, 'BUSINESS');
    await h.store.planLimits.apply({ changes: [{ plan: 'business', field: 'partners', value: 1, previousValue: 2, effectiveFrom: new Date(T0.getTime() - 1000) }], cancel: [], createdBy: 'op', batchId: 'b1', at: T0 });
    expect((await profileIn(h, o, profileId)).ownerLimit).toBe(2);
    expect((await invite(h, o, profileId, 'a@studio.ps')).status).toBe(201);
    expect((await invite(h, o, profileId, 'b@studio.ps')).status).toBe(409);
  });
});

describe('owners already there stay', () => {
  it('a profile over its plan’s seats keeps its owners and a pending invite still accepts; only a new invite is refused', async () => {
    const h = harness();
    const { o, profileId } = await owner(h, 'BUSINESS');
    const partner = await person(h);
    expect((await invite(h, o, profileId, partner.email)).status).toBe(201);
    const mail = h.transport.list({ to: partner.email }).filter((m) => m.template === 'owner-invite').at(-1)!;
    const token = /\/owner-invite#([A-Za-z0-9_-]{43})/.exec(mail.text)![1]!;
    // The operator cuts Business's partners to none: the invite already holds its seat.
    await h.store.planLimits.apply({ changes: [{ plan: 'business', field: 'partners', value: 0, previousValue: 2, effectiveFrom: new Date(T0.getTime() - 1000) }], cancel: [], createdBy: 'op', batchId: 'b2', at: T0 });
    expect((await invite(h, o, profileId, 'late@studio.ps')).status).toBe(409);
    const res = await h.app.request('/v1/owner-invites/accept', json({ token }, { ...partner.auth, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(200);
    const after = await profileIn(h, o, profileId);
    expect(after.owners).toHaveLength(2);
    expect(after.ownerLimit).toBe(1);
  });
});

describe('ownerCapForPlan', () => {
  it('is the creator plus the plan’s partners, and null (legacy) off the flag or with no plan row', () => {
    expect(ownerCapForPlan('starter', true, PLAN_LIMITS)).toBe(1);
    expect(ownerCapForPlan('solo', true, PLAN_LIMITS)).toBe(1);
    expect(ownerCapForPlan('business', true, PLAN_LIMITS)).toBe(3);
    expect(ownerCapForPlan('firm', true, PLAN_LIMITS)).toBe(4);
    expect(ownerCapForPlan('solo', false, PLAN_LIMITS)).toBeNull();
    expect(ownerCapForPlan('freelancer', true, PLAN_LIMITS)).toBeNull();
    expect(ownerCapForPlan('malafat', true, PLAN_LIMITS)).toBe(4); // MUT-1722: Firm's co-owners
    expect(ownerCapForPlan('none', true, PLAN_LIMITS)).toBeNull();
    expect(ownerCapForPlan(null, true, PLAN_LIMITS)).toBeNull();
  });
});
