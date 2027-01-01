import { malafatCovered } from './malafat-cover.js';
import type { PlanBusinessCount } from './owner-cap.js';
import { keepOpenChoice, waitsForItsBill } from './business-cap.js';
import { entitlementsFor } from './coverage.js';
import type { OrganizationLineFact } from './entitlement.js';
import { FREE_PLAN } from './plans.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { ownedProfilesOf } from '../personal-profile.js';

/**
 * MUT-2630 (Basel, wireframe A): every business buys its own line on Barmajiyat billing (business.brmajiyat.com). It
 * takes the engine here (BILLING_ENGINE) and the person's Barmajiyat account: the bill page knows nobody else. Without
 * either, the plan sold to the person is what there is, unchanged.
 */
export async function billedPerBusiness(store: Pick<LedgerStore, 'billingEngine' | 'barmajiyatIdentities'>, userId: string): Promise<{ uid: string } | null> {
  if (!store.billingEngine) return null;
  const link = await store.barmajiyatIdentities.findByUser(userId);
  return link ? { uid: link.uid } : null;
}

/**
 * MUT-2630 (Basel, 25 December 2026): with the engine on, a plan is bought for one business on its bill page and never
 * for the whole person. Why this person's Checkout is refused, or null where the engine is off and nothing changes.
 */
export async function personPlanRefusalOf(store: LedgerStore, userId: string): Promise<'CONNECT_BARMAJIYAT_FIRST' | 'BUSINESS_FIRST' | 'BILLED_PER_BUSINESS' | null> {
  if (!store.billingEngine) return null;
  if (!(await billedPerBusiness(store, userId))) return 'CONNECT_BARMAJIYAT_FIRST';
  const businesses = (await ownedProfilesOf(store, userId)).filter((p) => p.personalOwnerUserId === null && p.profileType !== 'PERSONAL');
  return businesses.length > 0 ? 'BILLED_PER_BUSINESS' : 'BUSINESS_FIRST';
}

/** The businesses that pay with a line of their own: none of them counts against the person's plan. */
export async function businessesWithOwnLine(store: Pick<LedgerStore, 'billing'>, userId: string, organizationIds: readonly string[], now: Date): Promise<Set<string>> {
  if (organizationIds.length === 0) return new Set();
  const { lines } = await store.billing.factsFor({ ownerUserIds: [userId], organizationIds: [...organizationIds] });
  return ownLinesOf(lines, now);
}

export const ownLinesOf = (lines: readonly OrganizationLineFact[] | undefined, now: Date): Set<string> =>
  new Set((lines ?? []).filter((l) => l.movedFrom === undefined && (l.until === null || l.until > now)).map((l) => l.organizationId));

/**
 * Whether one business past the count may be made now, to be bought on the bill page: one waits at a time, so nobody
 * collects read-only businesses. On Starter a person past the count picks their active one first. On a plan, pilot or
 * trial (MUT-2855) the ones past it stay open and another can be bought; `waiting`: one of theirs already waits.
 */
export const maySellAnother = (count: PlanBusinessCount, waiting: boolean): boolean => (count.plan === FREE_PLAN ? count.owned === count.cap : count.owned >= count.cap && !waiting);

/** MUT-2855: whether one of the businesses they created waits for its own bill. */
export async function oneWaits(store: LedgerStore, userId: string, now: Date): Promise<boolean> {
  const owned = (await ownedProfilesOf(store, userId)).filter((p) => p.personalOwnerUserId === null);
  const connected = new Set((await store.integrations.listByOrganizationsAndProvider(owned.map((o) => o.id), 'MALAFAT')).filter((i) => i.status === 'CONNECTED').map((i) => i.organizationId));
  return [...(await entitlementsFor(store, owned.map((organization) => ({ organization, malafatConnected: connected.has(organization.id) })), now)).values()].some(waitsForItsBill);
}

/**
 * Before that business is made: the ones the person already uses are stored as their choice, so the new one is the one
 * that waits (read-only, `planLimit`) and theirs stay open (`keepOpenChoice`, as for an app's business, ADR-799).
 * `cap` is the free plan's count whatever the person is on: the choice is read only on Starter.
 */
export async function keepBusinessesOpen(store: LedgerStore, userId: string, cap: number, requestId: string, now: Date): Promise<void> {
  const owned = (await ownedProfilesOf(store, userId)).filter((p): p is Organization => p.personalOwnerUserId === null);
  const [paid, facts] = await Promise.all([businessesWithOwnLine(store, userId, owned.map((o) => o.id), now), store.billing.factsFor({ ownerUserIds: [userId], organizationIds: [] })]);
  const covered = await malafatCovered(store, owned.map((o) => o.id), now);
  const free = owned.filter((o) => !covered.has(o.id) && !paid.has(o.id)).map((o) => o.id);
  const choice = keepOpenChoice(free, facts.activeBusinesses?.get(userId) ?? [], cap);
  if (!choice) return;
  const audit = choice.map((organizationId) => ({ organizationId, actorType: 'USER' as const, actorId: userId, action: 'billing.active_businesses_chosen', entityType: 'user', entityId: userId, requestId, metadata: { active: choice } }));
  await store.billing.setActiveBusinesses(userId, choice, now, audit);
}
