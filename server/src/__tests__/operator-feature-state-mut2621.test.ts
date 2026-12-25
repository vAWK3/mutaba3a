import { describe, expect, it } from 'vitest';
import { FEATURE_REGISTRY, featureStates, isListedEntry, LISTED_FEATURES, openToEveryone, type FeatureEntry } from '../features.js';
import { dueReminders, keptOffDue, registryHolds } from '../operator/kept-off.js';
import { ADMIN, get, harness, json, operator, person, read, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/** MUT-2621: the operator turns a feature off for one person and back, with why; kept-off records and their reminders. */
const set = (h: Harness, userId: string, feature: string, body: unknown, token: string) =>
  h.app.request(`/v1/operator/accounts/${userId}/features/${feature}/state`, json(body, withSession(token), 'PUT'));

const stateOf = async (h: Harness, userId: string, feature: string, token: string) =>
  (await read(await get(h, `/v1/operator/accounts/${userId}`, token))).account.featureStates.find((s: Loose) => s.feature === feature);

async function auditOf(h: Harness, userId: string) {
  const [m] = await h.store.memberships.listByUser(userId);
  return (await h.store.audit.list(m!.organizationId, {}, { limit: 100, cursor: null })).items.filter((e) => e.action.startsWith('user.feature_'));
}

const adminGrant = (h: Harness, userId: string, feature: string, method = 'PUT') => h.app.request(`/admin/v1/users/${userId}/features/${feature}`, { method, headers: ADMIN });

describe('the operator’s switch for one person', () => {
  it('turns a granted feature off and on again, audited with who, what, for whom and why', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    expect(await stateOf(h, p.id, 'budget', op.token)).toMatchObject({ on: false, why: 'not_given' });
    expect(await read(await set(h, p.id, 'budget', { on: true, reason: 'Asked for it' }, op.token))).toEqual({ feature: 'budget', on: true, changed: true });
    expect(await stateOf(h, p.id, 'budget', op.token)).toMatchObject({ on: true, why: 'them' });
    expect(await read(await set(h, p.id, 'budget', { on: false, reason: 'Not ready' }, op.token))).toEqual({ feature: 'budget', on: false, changed: true });
    expect(await h.store.features.activeFor(p.id)).toEqual([]);
    expect((await auditOf(h, p.id)).map((e) => [e.action, e.actorId, e.entityId, e.metadata]).sort()).toEqual([
      ['user.feature_granted', op.id, p.id, { feature: 'budget', reason: 'Asked for it' }],
      ['user.feature_revoked', op.id, p.id, { feature: 'budget', reason: 'Not ready' }],
    ]);
  });

  it('people turned off through invoice_inbox_off and agent_access_off stay off, and are lifted by their feature’s switch', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    // The rows as they are written today, by the routes that wrote them.
    for (const f of ['invoice_inbox', 'invoice_inbox_off', 'agent_access_off']) expect((await adminGrant(h, p.id, f)).status).toBe(200);
    expect(await stateOf(h, p.id, 'invoice_inbox', op.token)).toMatchObject({ on: false, why: 'turned_off' });
    expect(await stateOf(h, p.id, 'agent_access', op.token)).toMatchObject({ on: false, why: 'turned_off' });
    const view = (await read(await get(h, `/v1/operator/accounts/${p.id}`, op.token))).account;
    expect(view.availableFeatures.filter((f: string) => f.endsWith('_off'))).toEqual([]);
    expect(view.features).toEqual([]);

    expect((await set(h, p.id, 'invoice_inbox', { on: true, reason: 'Back' }, op.token)).status).toBe(200);
    expect(await h.store.features.activeFor(p.id)).toEqual(expect.arrayContaining(['invoice_inbox', 'agent_access_off']));
    expect(await h.store.features.activeFor(p.id)).not.toContain('invoice_inbox_off');
    expect((await auditOf(h, p.id)).find((e) => e.action === 'user.feature_turned_on')?.metadata).toEqual({ feature: 'invoice_inbox', reason: 'Back' });
  });

  it('turning off what is open to everyone writes an off row with its reason, and keeps the grant', async () => {
    const h = harness();
    const p = await person(h);
    expect((await adminGrant(h, p.id, 'trial_cap_90')).status).toBe(200);
    // The harness runs every switch off, so the store is asked as the switched-on server would ask it.
    await h.store.features.turnOff({ userId: p.id, feature: 'budget_off', by: 'operator', reason: 'Too early', at: h.clock.now, audit: [] });
    const states = featureStates({ everyone: { budget: true }, unavailable: new Set() }, await h.store.features.activeFor(p.id), await h.store.features.offs(p.id));
    expect(states.find((s) => s.feature === 'budget')).toMatchObject({ on: false, why: 'turned_off', everyone: true, reason: 'Too early', since: h.clock.now.toISOString() });
    expect(states.find((s) => s.feature === 'trial_cap_90')).toMatchObject({ on: true, why: 'them' });
  });

  it('the person’s own Claude switch cannot lift the operator’s off, and the operator cannot lift theirs', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    await h.store.features.turnOff({ userId: p.id, feature: 'agent_access_off', by: 'operator', reason: 'Misused', at: h.clock.now, audit: [] });
    await h.store.features.setAgentAccess({ userId: p.id, on: true, at: h.clock.now, audit: [], agentGrants: { audit: [] } });
    expect(await h.store.features.activeFor(p.id)).toContain('agent_access_off');

    const other = await person(h);
    await h.store.features.setAgentAccess({ userId: other.id, on: false, at: h.clock.now, audit: [], agentGrants: { audit: [] } });
    expect(await stateOf(h, other.id, 'agent_access', op.token)).toMatchObject({ on: false, why: 'turned_off_by_them' });
    const res = await set(h, other.id, 'agent_access', { on: true, reason: 'Help' }, op.token);
    expect([res.status, (await read(res)).error.details?.reason]).toEqual([409, 'TURNED_OFF_BY_PERSON']);
  });

  it('only an operator can change these, a reason is required, and an off row is not a feature', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    const stranger = await operator(h);
    await h.store.users.setOperator({ userId: stranger.id, operator: false, at: h.clock.now, audit: [] });
    expect((await set(h, p.id, 'budget', { on: true, reason: 'x' }, stranger.token)).status).toBe(404);
    expect((await h.app.request(`/v1/operator/accounts/${p.id}/features/budget/state`, json({ on: true, reason: 'x' }, {}, 'PUT'))).status).toBeGreaterThanOrEqual(401);
    for (const body of [{ on: true }, { on: true, reason: '   ' }, { on: true, reason: 'x'.repeat(501) }]) expect((await set(h, p.id, 'budget', body, op.token)).status).toBe(422);
    expect((await set(h, p.id, 'invoice_inbox_off', { on: true, reason: 'x' }, op.token)).status).toBe(422);
    expect(await h.store.features.activeFor(p.id)).toEqual([]);
  });
});

describe('the registry', () => {
  it('a new feature is on by default, with no switch and nothing kept off', () => {
    expect(openToEveryone('budget', {}, { kind: 'launch' })).toBe(true);
    expect(openToEveryone('budget', {}, { kind: 'launch', keptOff: { by: 'Basel', since: '2026-12-25', why: 'x' } })).toBe(false);
  });

  it('lists neither the off rows nor a paid add-on', () => {
    expect(Object.entries(FEATURE_REGISTRY).filter(([, e]) => !isListedEntry(e)).map(([f]) => f)).toEqual(['agent_access_off', 'invoice_inbox_off']);
    const addOn: FeatureEntry = { kind: 'paid_add_on' };
    expect(isListedEntry(addOn)).toBe(false);
    expect(openToEveryone('budget', { budget: true }, addOn)).toBe(false);
    expect(LISTED_FEATURES).not.toContain('invoice_inbox_off');
  });

  it('records who keeps a feature off for everyone, why and since when', () => {
    expect(registryHolds().map((h) => h.feature)).toEqual(['accountant_access', 'team_access', 'issuing_foreign_currency']);
    for (const hold of registryHolds()) expect(hold).toMatchObject({ by: 'Basel', since: new Date('2026-12-25'), userId: null, why: expect.stringContaining('MUT-') });
  });
});

describe('the reminder’s due calculation', () => {
  const since = new Date('2026-12-25T00:00:00Z');
  const hold = { feature: 'budget' as const, userId: null, by: 'Basel', why: 'x', since, decidedAt: null };
  const at = (days: number) => new Date(since.getTime() + days * 86_400_000);

  it('is due seven days on, again every seven days, and never once decided', () => {
    expect(dueReminders([hold], at(6.9))).toEqual([]);
    expect(dueReminders([hold], at(7))).toMatchObject([{ feature: 'budget', number: 1 }]);
    expect(dueReminders([hold], at(13.9))).toMatchObject([{ number: 1 }]);
    expect(dueReminders([hold], at(21))).toMatchObject([{ number: 3 }]);
    expect(dueReminders([{ ...hold, decidedAt: at(8) }], at(30))).toEqual([]);
  });

  it('covers the registry and the people an operator turned something off for, not their own switch', async () => {
    const h = harness();
    const store = h.store;
    const [mine, theirs] = [await person(h), await person(h)];
    await store.features.turnOff({ userId: mine.id, feature: 'budget_off', by: 'operator', reason: 'Too early', at: since, audit: [] });
    await store.features.setAgentAccess({ userId: theirs.id, on: false, at: since, audit: [], agentGrants: { audit: [] } });
    const due = await keptOffDue(store, at(7));
    expect(due.filter((d) => d.userId !== null)).toMatchObject([{ userId: mine.id, feature: 'budget', why: 'Too early', number: 1 }]);
    expect(due.filter((d) => d.userId === null)).toHaveLength(3);
  });
});
