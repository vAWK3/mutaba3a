import { describe, expect, it } from 'vitest';
import { ownerCapForPlan } from '../billing/owner-cap.js';
import { OWNERS_CEILING } from '../co-owners.js';
import { PLAN_LIMITS } from '../billing/plans.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { BillingTierRecord } from '../repositories/ports.js';
import { accountantHarness, businessOf, idem, json, person, read, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-704 (amends ADR-163, ADR-387): a business's owner seats follow its creator's plan: Starter is the creator
 * alone, a paid plan has no number (MUT-2634), with PAID_BUSINESS_CAPS on. Off, or with no plan row, the
 * legacy three. Only a new invite is checked; owners already there stay.
 */

function harness(options: { paidBusinessCaps?: boolean } = {}) {
  return accountantHarness({ ownerInvites: true, store: new MemoryLedgerStore({ starterPlan: true, paidBusinessCaps: options.paidBusinessCaps ?? true }) });
}

let seq = 0;
async function subscribe(h: AccountantHarness, userId: string, tier: BillingTierRecord): Promise<void> {
  const customer = `cus_cap_${userId}`;
  await h.store.billing.saveAccount({ stripeCustomerId: customer, userId, country: 'IL', currency: 'ILS', at: T0, linkAudit: [] });
  await h.store.billing.saveSubscription({
    stripeCustomerId: customer, stripeSubscriptionId: `sub_cap_${userId}`, tier, organizationId: null, status: 'active', currentPeriodEnd: new Date(T0.getTime() + 20 * 86_400_000), cancelAtPeriodEnd: false,
    priceLookupKey: `${tier.toLowerCase()}_list_monthly_ils`, founderUntil: null, offerId: null, stripeUpdatedAt: new Date(T0.getTime() + ++seq * 1000), at: T0, audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
  });
}

const invite = (h: AccountantHarness, by: Person, profileId: string, email: string) =>
  h.app.request(`/v1/profiles/${profileId}/owner-invites`, json({ email }, { ...by.auth, ...idem() }));
/** A person invited to co-own, with the token their mail carried. */
async function invited(h: AccountantHarness, by: Person, profileId: string): Promise<{ partner: Person; token: string }> {
  const partner = await person(h);
  expect((await invite(h, by, profileId, partner.email)).status).toBe(201);
  const mail = h.transport.list({ to: partner.email }).filter((m) => m.template === 'owner-invite').at(-1)!;
  return { partner, token: /\/owner-invite#([A-Za-z0-9_-]{43})/.exec(mail.text)![1]! };
}
const accept = (h: AccountantHarness, { partner, token }: { partner: Person; token: string }) => h.app.request('/v1/owner-invites/accept', json({ token }, { ...partner.auth, ...idem() }));
const profileIn = async (h: AccountantHarness, p: Person, id: string): Promise<Loose> => (await read(await h.app.request('/v1/me', { headers: p.auth }))).profiles.find((x: Loose) => x.id === id);

async function owner(h: AccountantHarness, tier: BillingTierRecord | null) {
  const o = await person(h);
  if (tier) await subscribe(h, o.userId, tier);
  return { o, profileId: await businessOf(h, o, 'Studio') };
}

describe('the cap by plan', () => {
  it('Starter: the owner alone, so an invite is refused with the move-up offer', async () => {
    const h = harness();
    const { o, profileId } = await owner(h, null);
    expect((await profileIn(h, o, profileId)).ownerLimit).toBe(1);
    const res = await invite(h, o, profileId, 'a@studio.ps');
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toEqual({ reason: 'OWNER_LIMIT', limit: 1, plan: 'starter', nextPlan: 'solo' });
    expect(h.transport.list({ to: 'a@studio.ps' })).toEqual([]);
  });

  // MUT-2634 (Basel, 2026-12-31): MTB3A isn't sold per person.
  it.each(['SOLO', 'BUSINESS', 'FIRM'] as const)('%s: no number of partners, whatever the limits rows say', async (tier) => {
    const h = harness();
    const { o, profileId } = await owner(h, tier);
    const plan = tier.toLowerCase() as 'solo';
    await h.store.planLimits.apply({ changes: [{ plan, field: 'partners', value: 1, previousValue: PLAN_LIMITS[plan].partners, effectiveFrom: new Date(T0.getTime() - 1000) }], cancel: [], createdBy: 'op', batchId: 'b1', at: T0 });
    expect((await profileIn(h, o, profileId)).ownerLimit).toBe(OWNERS_CEILING);
    for (let i = 0; i < 5; i += 1) expect((await invite(h, o, profileId, `p${i}@studio.ps`)).status).toBe(201);
  });

  it('a fourth owner accepts on a paid plan: the seat was checked when the invite was sent', async () => {
    const h = harness();
    const { o, profileId } = await owner(h, 'SOLO');
    for (let i = 0; i < 3; i += 1) expect((await accept(h, await invited(h, o, profileId))).status).toBe(200);
    expect((await profileIn(h, o, profileId)).owners).toHaveLength(4);
  });

  it('a Malafat-connected profile of a Starter creator has no number either', async () => {
    const h = harness();
    const { o, profileId } = await owner(h, null);
    await h.store.integrations.connect({ organizationId: profileId, provider: 'MALAFAT', externalTenantId: `t-1722-${++seq}`, displayName: 'Firm', connectedByApiKeyId: null, at: T0 } as Loose);
    expect((await profileIn(h, o, profileId)).ownerLimit).toBe(OWNERS_CEILING);
    for (let i = 0; i < 4; i += 1) expect((await invite(h, o, profileId, `m${i}@studio.ps`)).status).toBe(201);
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
});

describe('owners already there stay', () => {
  it('back on Starter, a business keeps its owners and a pending invite still accepts; only a new invite is refused', async () => {
    const h = harness();
    const { o, profileId } = await owner(h, null);
    const hour = (n: number) => new Date(T0.getTime() + n * 3_600_000);
    await h.store.billing.createGrant({ id: crypto.randomUUID(), userId: o.userId, organizationId: null, tier: 'SOLO', reason: 'test', expiresAt: hour(1), grantedBy: 'admin', at: T0, audit: [] });
    const pending = await invited(h, o, profileId);
    h.setNow(hour(2));
    expect((await profileIn(h, o, profileId)).ownerLimit).toBe(1);
    expect((await invite(h, o, profileId, 'late@studio.ps')).status).toBe(409);
    const res = await accept(h, pending);
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await profileIn(h, o, profileId)).owners).toHaveLength(2);
  });
});

describe('ownerCapForPlan', () => {
  it('is the creator plus the plan’s partners, and null (legacy) off the flag or with no plan row', () => {
    expect(ownerCapForPlan('starter', true, PLAN_LIMITS)).toBe(1);
    expect(ownerCapForPlan('solo', true, PLAN_LIMITS)).toBe(OWNERS_CEILING);
    expect(ownerCapForPlan('business', true, PLAN_LIMITS)).toBe(OWNERS_CEILING);
    expect(ownerCapForPlan('firm', true, PLAN_LIMITS)).toBe(OWNERS_CEILING);
    expect(ownerCapForPlan('solo', false, PLAN_LIMITS)).toBeNull();
    expect(ownerCapForPlan('freelancer', true, PLAN_LIMITS)).toBeNull();
    expect(ownerCapForPlan('malafat', true, PLAN_LIMITS)).toBe(OWNERS_CEILING);
    expect(ownerCapForPlan('none', true, PLAN_LIMITS)).toBeNull();
    expect(ownerCapForPlan(null, true, PLAN_LIMITS)).toBeNull();
  });
});
