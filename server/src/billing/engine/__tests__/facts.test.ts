import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import { entitlementsFor } from '../../coverage.js';
import { MALAFAT_GRANTED_BY, resolveEntitlement, wireSource, type BillingFacts, type GrantFact, type SubscriptionFact } from '../../entitlement.js';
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
  return { store, facts, reader, userId: user.id, orgId, of: async () => (await reader.of([orgId], NOW)).get(orgId)!, gate: async () => (await entitlementsFor(store, [{ organization: personalOrganization, malafatConnected: false }], NOW)).get(orgId)! };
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
    const [c] = (await s.of()).covered;
    expect(c!.renews).toBe(false);
    // BAR-417: a pack beside it ends that day.
    expect(c!.endsOn).toBe(c!.paidThrough);
  });
  it.each([['whose payment failed', { status: 'past_due' }], ['that will pause', { pausedFrom: inDays(5) }], ['that renews', {}]])('one %s has no last day (BAR-417)', async (_, o) => {
    const s = await setup();
    s.facts.subscriptions = [sub(s.userId, o)];
    const [c] = (await s.of()).covered;
    expect(c).toBeDefined();
    expect(c).not.toHaveProperty('endsOn');
  });
  it('a plan its owner pays for is told also while a grant or Malafat hides it, with its last day when it was ended (BAR-417)', async () => {
    const s = await setup();
    s.facts.grants = [grant(s.userId, { expiresAt: inDays(60) })];
    expect(await s.of()).not.toHaveProperty('behind');
    s.facts.subscriptions = [sub(s.userId, { tier: 'SOLO', currentPeriodEnd: inDays(10) })];
    expect(await s.of()).toMatchObject({ covered: [], given: [{ grantRef: 'g1' }], behind: [{ app: 'mtb3a', plan: 'solo' }] });
    expect((await s.of()).behind![0]).not.toHaveProperty('endsOn');
    s.facts.subscriptions = [sub(s.userId, { tier: 'SOLO', currentPeriodEnd: inDays(10), cancelAtPeriodEnd: true })];
    expect((await s.of()).behind).toEqual([{ app: 'mtb3a', plan: 'solo', endsOn: '2027-01-20' }]);
    s.facts.subscriptions = [sub(s.userId, { status: 'canceled', currentPeriodEnd: inDays(-1) })];
    expect(await s.of()).not.toHaveProperty('behind');
    // Nothing hides it: it is what covers MTB3A.
    s.facts.grants = []; s.facts.subscriptions = [sub(s.userId)];
    expect(await s.of()).not.toHaveProperty('behind');
    s.store.integrations.listByOrganizationsAndProvider = async () => [{ organizationId: s.orgId, status: 'CONNECTED' }] as never;
    expect((await s.of()).behind).toEqual([{ app: 'mtb3a', plan: 'business' }]);
  });
  it('an operator’s grant is a plan given to its owner, to its last day', async () => {
    const s = await setup();
    s.facts.grants = [grant(s.userId, { expiresAt: new Date('2027-03-14T22:00:00Z') }), grant('somebody-else', { id: 'g2' }), grant(s.userId, { id: 'g3', revokedAt: NOW }), grant(s.userId, { id: 'g4', expiresAt: NOW })];
    expect(await s.of()).toEqual({ covered: [], granted: [], given: [{ grantRef: 'g1', app: 'mtb3a', plan: 'business', until: '2027-03-14' }] });
    // Its owner has a Barmajiyat account now: only then can it move.
    await s.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: s.userId, proof: 'PASSWORD', at: NOW, audit: [] });
    expect((await s.of()).given).toMatchObject([{ grantRef: 'g1', uid: 'uid-1' }]);
  });
  it('a grant of the organization’s own names nobody', async () => {
    const s = await setup();
    s.facts.grants = [grant(s.userId, { userId: null, organizationId: s.orgId })];
    expect((await s.of()).given).toEqual([{ grantRef: 'g1', app: 'mtb3a', plan: 'business' }]);
  });
  it('says of a grant that its owner ever paid, whatever became of the plan', async () => {
    const s = await setup();
    s.facts.grants = [grant(s.userId)];
    s.facts.subscriptions = [sub(s.userId, { status: 'incomplete_expired' })];
    expect((await s.of()).given![0]).not.toHaveProperty('paid');
    s.facts.subscriptions = [sub(s.userId, { status: 'canceled', currentPeriodEnd: inDays(-90) })];
    expect((await s.of()).given![0]).toMatchObject({ paid: true });
  });
  it('knows what somebody owns and was given, ended grants too, by their Barmajiyat uid', async () => {
    const s = await setup();
    s.facts.grants = [grant(s.userId, { revokedAt: NOW })];
    expect(await s.reader.person('uid-1')).toBeNull();
    await s.store.barmajiyatIdentities.link({ uid: 'uid-1', userId: s.userId, proof: 'PASSWORD', at: NOW, audit: [] });
    expect(await s.reader.person('uid-1')).toEqual({ orgIds: [s.orgId], refs: ['g1'], paid: false });
  });
  it('Malafat’s add-on pays for MTB3A there, so no grant is told', async () => {
    const s = await setup();
    s.facts.grants = [grant(s.userId)];
    s.store.integrations.listByOrganizationsAndProvider = async () => [{ organizationId: s.orgId, status: 'CONNECTED' }] as never;
    expect((await s.of()).given).toEqual([]);
  });
  it('a firm’s Malafat grant turns MTB3A on in the bill’s answer while it is connected, and leaves it for sale (MUT-2812)', async () => {
    const s = await setup();
    s.facts.grants = [grant(s.userId, { userId: null, organizationId: s.orgId, tier: 'FIRM', grantedBy: MALAFAT_GRANTED_BY })];
    // Not connected: nothing, and never told as an operator’s plan, which would stop the sale.
    expect(await s.of()).toEqual({ covered: [], granted: [], given: [] });
    await s.store.integrations.connect({ organizationId: s.orgId, provider: 'MALAFAT', externalTenantId: 't-kept', displayName: 'Firm', connectedByApiKeyId: null, at: NOW });
    for (const on of [false, true]) {
      s.store.setMalafatPays(on);
      const f = await s.of();
      expect(f).toMatchObject({ covered: [], given: [] });
      expect(f.granted.length).toBeGreaterThan(0);
      expect(f.granted.every((g) => g.key.startsWith('mtb3a.'))).toBe(true);
    }
    s.facts.grants = [];
    expect((await s.of()).granted).toEqual([]);
  });
  it('a grant moved away no longer hides the plan its owner pays for', async () => {
    const s = await setup();
    s.facts.grants = [grant(s.userId)];
    s.facts.subscriptions = [sub(s.userId)];
    expect((await s.of()).covered).toEqual([]);
    s.store.organizationLines = async ([id]) => [{ organizationId: id!, tier: 'BUSINESS', until: inDays(-1), movedFrom: 'g1' }];
    expect((await s.of()).covered).toMatchObject([{ app: 'mtb3a', plan: 'business' }]);
  });
  it('a trial of their own leaves no second one', async () => {
    const s = await setup();
    s.facts.trialStarts = new Map([[s.userId, inDays(-200)]]);
    expect(await s.of()).toEqual({ covered: [], granted: [], given: [], trialled: ['mtb3a'] });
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
  describe('a grant moved to the organization', () => {
    const moved = (until: Date) => ({ ...base, lines: [{ organizationId: 'o1', tier: 'BUSINESS' as const, until, movedFrom: 'g1' }] });
    it('is an operator’s grant to its own end, and the person’s is gone there alone', () => {
      const facts = { ...moved(inDays(5)), grants: [grant('u1', { tier: 'FIRM' })] };
      expect(resolveEntitlement(profile, facts, NOW)).toEqual({ state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: inDays(5) });
      expect(resolveEntitlement({ ...profile, organizationId: 'o2' }, facts, NOW)).toMatchObject({ source: 'OPERATOR', tier: 'FIRM', until: null });
    });
    it('is over on its day, though the person’s goes on elsewhere, also as an Accountant’s', () => {
      expect(resolveEntitlement(profile, { ...moved(inDays(-1)), grants: [grant('u1')] }, NOW).state).toBe('READ_ONLY');
      expect(resolveEntitlement({ ...profile, business: true }, { ...moved(inDays(-1)), grants: [grant('u1', { tier: 'ACCOUNTANT' })] }, NOW).state).toBe('READ_ONLY');
    });
    it('has no week after it, though the person’s pilot has', () => {
      const pilot = grant('u1', { cohort: 'first', expiresAt: inDays(-1) });
      expect(resolveEntitlement(profile, { ...base, grants: [pilot] }, NOW, { starter: true, pilotEnd: true }).source).toBe('PILOT_GRACE');
      expect(resolveEntitlement(profile, { ...moved(inDays(-1)), grants: [pilot] }, NOW, { starter: true, pilotEnd: true }).source).toBe('STARTER');
    });
    it('stays when the operator takes the person’s back', () => {
      expect(resolveEntitlement(profile, { ...moved(inDays(5)), grants: [grant('u1', { revokedAt: NOW })] }, NOW)).toMatchObject({ source: 'OPERATOR', until: inDays(5) });
    });
  });
  it('another organization’s line gives nothing here', () => {
    expect(resolveEntitlement({ ...profile, organizationId: 'o2' }, line('FIRM'), NOW).state).toBe('READ_ONLY');
  });
  it('reads a line that is on or whose bill is not paid (MUT-2813), and none that ended or was paused', async () => {
    const on: OrgState = { ...emptyOrg('2027-01-01'), lines: [{ line: 'mtb3a.business', plan: 'business', kind: 'flat', interval: 'month', since: '2027-01-01' }] };
    const of = (o: Partial<OrgState>) => organizationLines({ orgs: async () => new Map([['o1', { ...on, ...o }]]) }, () => NOW)(['o1']);
    expect(await of({})).toEqual([{ organizationId: 'o1', tier: 'BUSINESS', until: null }]);
    expect(await of({ paused: true })).toEqual([]);
    expect(await of({ pastDue: { since: '2026-12-04', readOnlyFrom: '2027-01-01' } })).toEqual([{ organizationId: 'o1', tier: 'BUSINESS', until: null, unpaid: true }]);
    expect(await of({ lines: [{ ...on.lines[0]!, endsAt: '2027-01-05' }] })).toEqual([]);
    // Ended while its bill is open: still that plan, unpaid.
    const pastDue = { since: '2026-12-04', readOnlyFrom: '2027-01-01' };
    expect(await of({ lines: [], pastDue, unpaidPlans: { mtb3a: 'business' } })).toMatchObject([{ tier: 'BUSINESS', unpaid: true }]);
    // Another app's bill doesn't end a trial; the day after its last, the business is read-only like the rest.
    const trial = (trialEndsOn: string) => ({ pastDue, lines: [{ ...on.lines[0]!, trialEndsOn }] });
    expect(await of(trial('2027-01-10'))).toEqual([{ organizationId: 'o1', tier: 'BUSINESS', until: new Date('2027-01-10T22:00:00Z') }]);
    expect(await of(trial('2027-01-09'))).toMatchObject([{ unpaid: true }]);
    // Midnight in Jerusalem after its last day.
    expect(await of({ lines: [], planGrants: [{ app: 'mtb3a', plan: 'solo', grantRef: 'gift:mtb3a', charged: 0, gift: { reason: 'r', by: 'op', addOns: [] } }] })).toEqual([{ organizationId: 'o1', tier: 'SOLO', until: null, movedFrom: 'gift:mtb3a' }]);
    expect(await of({ lines: [], planGrants: [{ app: 'mtb3a', plan: 'solo', until: '2027-01-05', grantRef: 'g1', charged: 0 }] })).toEqual([{ organizationId: 'o1', tier: 'SOLO', until: new Date('2027-01-05T22:00:00Z'), movedFrom: 'g1' }]);
  });
});
