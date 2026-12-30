import { describe, expect, it } from 'vitest';
import { entitlementsFor } from '../billing/coverage.js';
import { handoverRefusal } from '../co-owners.js';
import type { Organization } from '../repositories/ports.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { BillingTierRecord } from '../repositories/ports.js';
import { accountantHarness, idem, json, person, read, T0, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * BAR-76 (Basel, 2026-12-21, edge rules A): the businesses a person owns follow their plan (Starter 1, Solo 1, Business
 * 3, Firm 6, PLAN_LIMITS.businesses); the flat MAX_OWNED_PROFILES no longer decides for a person a plan caps. Only
 * businesses they created count: never a co-owned one, the personal profile or a Malafat-covered business (MUT-1722).
 * Someone already past it keeps every business (none turns read-only) and adds none.
 */

function harness(options: { paidBusinessCaps?: boolean } = {}) {
  return accountantHarness({ planCheckout: true, paymentsOpen: true, store: new MemoryLedgerStore({ starterPlan: true, paidBusinessCaps: options.paidBusinessCaps ?? true }) });
}

let seq = 0;
async function subscribe(h: AccountantHarness, userId: string, tier: BillingTierRecord): Promise<void> {
  const customer = `cus_bar76_${++seq}`;
  await h.store.billing.saveAccount({ stripeCustomerId: customer, userId, country: 'IL', currency: 'ILS', at: T0, linkAudit: [] });
  await h.store.billing.saveSubscription({
    stripeCustomerId: customer, stripeSubscriptionId: `sub_bar76_${seq}`, tier, organizationId: null, status: 'active', currentPeriodEnd: new Date(T0.getTime() + 20 * 86_400_000), cancelAtPeriodEnd: false,
    priceLookupKey: `${tier.toLowerCase()}_list_monthly_ils`, founderUntil: null, offerId: null, stripeUpdatedAt: T0, at: T0, audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
  });
}

const create = (h: AccountantHarness, p: Person, name: string, extra: Record<string, unknown> = {}) =>
  h.app.request('/v1/profiles', json({ name, type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', ...extra }, { ...p.auth, ...idem() }));

async function created(h: AccountantHarness, p: Person, name: string, extra: Record<string, unknown> = {}): Promise<string> {
  const res = await create(h, p, name, extra);
  expect(res.status, `${name}: ${res.status}`).toBe(201);
  return (await read(res)).id as string;
}

const limitsOf = async (h: AccountantHarness, p: Person): Promise<Loose> => (await read(await h.app.request('/v1/me', { headers: p.auth }))).limits;

describe('creating a business, per plan (AC1, AC7)', () => {
  it.each([
    [null, 'starter', 1],
    ['SOLO', 'solo', 1],
    ['BUSINESS', 'business', 3],
    ['FIRM', 'firm', 6],
  ] as const)('%s: under the cap and at it are created; one over is 409 PLAN_LIMIT {used, cap}', async (tier, plan, cap) => {
    const h = harness();
    const p = await person(h);
    if (tier) await subscribe(h, p.userId, tier);
    expect((await limitsOf(h, p)).businesses).toEqual({ owned: 0, cap, plan });
    for (let i = 0; i < cap; i += 1) await created(h, p, `Studio ${i}`);
    const limits = await limitsOf(h, p);
    expect(limits.businesses).toEqual({ owned: cap, cap, plan });
    // The personal profile plus the plan's businesses: Firm owns 7 profiles, past the flat 6.
    expect(limits).toMatchObject({ ownedProfiles: cap + 1, maxOwnedProfiles: cap + 1 });
    const over = await create(h, p, 'One more');
    expect(over.status).toBe(409);
    expect((await read(over)).error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'businesses', plan, used: cap, cap } });
  });

  it('PAID_BUSINESS_CAPS off: a paid plan is held only by the flat six profiles (PROFILE_LIMIT), and /v1/me names no count', async () => {
    const h = harness({ paidBusinessCaps: false });
    const p = await person(h);
    await subscribe(h, p.userId, 'SOLO');
    for (let i = 0; i < 5; i += 1) await created(h, p, `Studio ${i}`);
    const over = await create(h, p, 'Sixth');
    expect(over.status).toBe(409);
    expect((await read(over)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'PROFILE_LIMIT', limit: 6 } });
    expect((await limitsOf(h, p)).businesses).toBeUndefined();
  });
});

describe('what counts (AC2)', () => {
  it('a co-owned business never counts toward the co-owner’s plan', async () => {
    const h = harness();
    const creator = await person(h);
    const theirs = await created(h, creator, 'Their studio');
    const p = await person(h);
    await subscribe(h, p.userId, 'SOLO');
    await h.store.memberships.grantOwner(p.userId, theirs, h.now(), 3, { organizationId: theirs, actorType: 'ADMIN', actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: p.userId, requestId: 'test' });
    expect((await limitsOf(h, p)).businesses).toEqual({ owned: 0, cap: 1, plan: 'solo' });
    await created(h, p, 'Own studio');
    expect((await limitsOf(h, p)).businesses).toEqual({ owned: 1, cap: 1, plan: 'solo' });
    expect((await read(await create(h, p, 'Second'))).error).toMatchObject({ code: 'PLAN_LIMIT', details: { used: 1, cap: 1 } });
  });

  it('a Malafat-covered business and the personal profile never count (MUT-1722)', async () => {
    const h = harness();
    const p = await person(h);
    await subscribe(h, p.userId, 'BUSINESS');
    const covered = await created(h, p, 'Malafat books');
    await h.store.integrations.connect({ organizationId: covered, provider: 'MALAFAT', externalTenantId: `t-bar76-${++seq}`, displayName: 'Firm', connectedByApiKeyId: null, at: T0 } as Loose);
    for (let i = 0; i < 3; i += 1) await created(h, p, `Studio ${i}`);
    const limits = await limitsOf(h, p);
    expect(limits.businesses).toEqual({ owned: 3, cap: 3, plan: 'business' });
    expect(limits).toMatchObject({ ownedProfiles: 5, maxOwnedProfiles: 5 });
    expect((await read(await create(h, p, 'Fourth'))).error).toMatchObject({ code: 'PLAN_LIMIT', details: { used: 3, cap: 3 } });
  });
});

describe('already past the plan (AC3)', () => {
  it('keeps every business open and adds none', async () => {
    const h = harness();
    const p = await person(h);
    await subscribe(h, p.userId, 'BUSINESS');
    // Carried over (MUT-731 Q9), so past the count: four businesses on Business's three.
    const ids = [];
    for (let i = 0; i < 4; i += 1) ids.push(await created(h, p, `Carried ${i}`, { carriedOver: true }));
    expect((await limitsOf(h, p)).businesses).toEqual({ owned: 4, cap: 3, plan: 'business' });
    const over = await create(h, p, 'Fifth');
    expect((await read(over)).error).toMatchObject({ code: 'PLAN_LIMIT', details: { used: 4, cap: 3 } });
    const orgs = await Promise.all(ids.map(async (id) => ({ organization: (await h.store.organizations.getById(id))!, malafatConnected: false })));
    const states = await entitlementsFor(h.store, orgs, h.now());
    expect(ids.map((id) => states.get(id)!.state)).toEqual(['ACTIVE', 'ACTIVE', 'ACTIVE', 'ACTIVE']);
  });
});

describe('a handover to a person their plan caps (BAR-76)', () => {
  const organization = { id: 'o', ownerUserId: 'from', personalOwnerUserId: null, profileType: 'BUSINESS', memberSyncAt: null } as unknown as Organization;
  const facts = { organization, fromUserId: 'from', toUserId: 'to', toRole: 'OWNER' as const, maxOwnedProfiles: 6 };

  it('is held to the plan’s count, not the flat six', () => {
    expect(handoverRefusal({ ...facts, toOwnedCount: 6, businessCap: 6 })).toBeNull();
    expect(handoverRefusal({ ...facts, toOwnedCount: 7, businessCap: 6 })).toEqual({ kind: 'plan_limit', used: 6, cap: 6 });
    expect(handoverRefusal({ ...facts, toOwnedCount: 6, businessCap: null })).toEqual({ kind: 'profile_limit', count: 6, limit: 6 });
  });
});
