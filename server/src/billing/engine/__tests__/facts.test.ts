import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import { entitlementsFor } from '../../coverage.js';
import { resolveEntitlement, wireSource, type BillingFacts, type GrantFact, type SubscriptionFact } from '../../entitlement.js';
import { SUITE_CATALOG } from '../catalog.js';
import { personFacts } from '../facts.js';
import { emptyOrg, type OrgState } from '../ledger.js';
import { organizationLines } from '../lines.js';

const NOW = new Date('2027-01-10T09:00:00Z');
const inDays = (n: number) => new Date(NOW.getTime() + n * 86_400_000);

async function setup() {
  const store = new MemoryLedgerStore();
  const { user, personalOrganization } = await store.users.create({
    email: `${randomUUID()}@example.test`, displayName: 'Rana', passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', locale: 'en',
    personal: { name: 'Personal', slug: `personal-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOW,
  });
  const orgId = personalOrganization.id;
  const facts: Partial<BillingFacts> = {};
  const real = store.billing.factsFor;
  store.billing.factsFor = async (input) => ({ ...(await real(input)), ...facts }) as Awaited<ReturnType<typeof real>>;
  const reader = personFacts({ store, catalog: SUITE_CATALOG, idsAfter: async () => [] });
  return { store, facts, userId: user.id, orgId, of: async () => (await reader.of([orgId], NOW)).get(orgId)!, gate: async () => (await entitlementsFor(store, [{ organization: personalOrganization, malafatConnected: false }], NOW)).get(orgId)! };
}
const sub = (userId: string, o: object = {}) => ({ id: 's1', userId, organizationId: null, tier: 'BUSINESS', status: 'active', currentPeriodEnd: inDays(20), cancelAtPeriodEnd: false, pausedFrom: null, pauseResumesAt: null, endedAt: null, endedReason: null, trialEnd: null, createdAt: inDays(-60), priceLookupKey: 'business_list_yearly_ils', ...o }) as unknown as SubscriptionFact;
const grant = (userId: string, o: object = {}) => ({ id: 'g1', userId, organizationId: null, tier: 'BUSINESS', expiresAt: null, revokedAt: null, ...o }) as unknown as GrantFact;

describe('what a person’s own plan already gives', () => {
  it('a paid plan covers MTB3A, so it is not charged twice', async () => {
    const s = await setup();
    s.facts.subscriptions = [sub(s.userId)];
    const f = await s.of();
    expect(f.covered).toMatchObject([{ app: 'mtb3a', plan: 'business', interval: 'year', currency: 'ILS', renews: true }]);
    expect(JSON.stringify(f)).not.toContain('s1"');
  });
  it('one that ends at the period’s end doesn’t renew', async () => {
    const s = await setup();
    s.facts.subscriptions = [sub(s.userId, { cancelAtPeriodEnd: true })];
    expect((await s.of()).covered[0]!.renews).toBe(false);
  });
  it('a grant turns the plan’s things on and stands in nobody’s way to buy', async () => {
    const s = await setup();
    s.facts.grants = [grant(s.userId)];
    const f = await s.of();
    expect(f.covered).toEqual([]);
    expect(f.granted.length).toBeGreaterThan(0);
  });
  it('a trial of their own leaves no second one', async () => {
    const s = await setup();
    s.facts.trialStarts = new Map([[s.userId, inDays(-200)]]);
    expect(await s.of()).toMatchObject({ covered: [], granted: [], trialled: ['mtb3a'] });
  });
  it('the engine’s own line is not read back as somebody’s plan', async () => {
    const s = await setup();
    s.store.organizationLines = async ([id]) => [{ organizationId: id!, tier: 'FIRM', until: null }];
    expect(await s.gate()).toMatchObject({ state: 'ACTIVE', tier: 'FIRM' });
    expect(await s.of()).toMatchObject({ covered: [], granted: [] });
  });
});

describe('MTB3A’s own gates and an organization’s line', () => {
  const profile = { organizationId: 'o1', ownerUserId: 'u1', malafatConnected: false };
  const base: BillingFacts = { subscriptions: [], grants: [], trialStarts: new Map() };
  const line = (tier: 'SOLO' | 'BUSINESS' | 'FIRM') => ({ ...base, lines: [{ organizationId: 'o1', tier, until: null }] });
  it('gives the plan, sent to phones as a paid one', () => {
    const e = resolveEntitlement(profile, line('SOLO'), NOW);
    expect(e).toEqual({ state: 'ACTIVE', source: 'ORGANIZATION', tier: 'SOLO', until: null });
    expect(wireSource(e.source)).toBe('STRIPE');
  });
  it('never lowers what the person’s plan gives, and raises it when it is more', () => {
    expect(resolveEntitlement(profile, { ...line('SOLO'), subscriptions: [sub('u1')] }, NOW)).toMatchObject({ source: 'STRIPE', tier: 'BUSINESS' });
    expect(resolveEntitlement(profile, { ...line('FIRM'), subscriptions: [sub('u1')] }, NOW)).toMatchObject({ source: 'ORGANIZATION', tier: 'FIRM' });
    expect(resolveEntitlement(profile, { ...line('SOLO'), grants: [grant('u1')] }, NOW)).toMatchObject({ source: 'OPERATOR', tier: 'BUSINESS' });
  });
  it('another organization’s line gives nothing here', () => {
    expect(resolveEntitlement({ ...profile, organizationId: 'o2' }, line('FIRM'), NOW).state).toBe('READ_ONLY');
  });
  it('reads a line that is on, and none that ended, was paused or is off for not paying', async () => {
    const on: OrgState = { ...emptyOrg('2027-01-01'), lines: [{ line: 'mtb3a.business', plan: 'business', kind: 'flat', interval: 'month', since: '2027-01-01' }] };
    const of = (o: Partial<OrgState>) => organizationLines({ orgs: async () => new Map([['o1', { ...on, ...o }]]) }, () => NOW)(['o1']);
    expect(await of({})).toEqual([{ organizationId: 'o1', tier: 'BUSINESS', until: null }]);
    expect(await of({ paused: true })).toEqual([]);
    expect(await of({ pastDue: { since: '2026-12-04', readOnlyFrom: '2027-01-01' } })).toEqual([]);
    expect(await of({ lines: [{ ...on.lines[0]!, endsAt: '2027-01-05' }] })).toEqual([]);
  });
});
