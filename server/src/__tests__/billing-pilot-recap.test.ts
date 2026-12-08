import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ADMIN, get, harness, json, minutes, passwordSignIn, person, read, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1103 (epic MUT-1101, ADR-388): the pilot recap inside GET /v1/billing (memory store). Counts per profile and
 * per co-owner, the time-saved formula end to end, the flag off, and what older clients see.
 */
const PILOT = { tier: 'BUSINESS', reason: 'pilot Nasser & Co', cohort: 'dec-2026' } as const;
const adminGrant = (h: Harness, body: Record<string, unknown>) => h.app.request('/admin/v1/billing/grants', json(body, ADMIN));

async function signedIn(h: Harness) {
  const p = await person(h);
  const token = await passwordSignIn(h, p.email, p.password);
  return { ...p, token, billing: async () => (await read(await get(h, '/v1/billing', token))) as Loose };
}

async function business(h: Harness, token: string): Promise<string> {
  const res = await h.app.request('/v1/profiles', json({ name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...withSession(token), 'idempotency-key': randomUUID() }));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
}

async function coOwn(h: Harness, userId: string, organizationId: string) {
  const audit = { organizationId, actorType: 'ADMIN' as const, actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: userId, requestId: 'test' };
  expect((await h.store.memberships.grantOwner(userId, organizationId, h.clock.now, 3, audit)).kind).toBe('granted');
}

const startPilot = async (h: Harness, userId: string, days = 30) =>
  read(await adminGrant(h, { ...PILOT, userId, expiresAt: new Date(h.clock.now.getTime() + days * 86_400_000).toISOString() }));

const expense = (organizationId: string, createdByUserId: string, over: Record<string, unknown> = {}) => ({
  organizationId, occurredOn: '2026-10-27', amountMinor: 1_000n, currency: 'ILS', title: null, vendor: 'Cafe', categoryId: null, customerId: null, projectId: null, notes: null,
  vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId, ...over,
});

async function scanned(h: Harness, organizationId: string, userId: string, over: Record<string, unknown> = {}) {
  const e = await h.store.expenses.create(expense(organizationId, userId, over), h.clock.now);
  await h.store.expenseReceipts.create({ organizationId, expenseId: e.id, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-10-27', uploadedByUserId: userId, requestId: null }, h.clock.now);
  return e;
}

const rowCounts = (recap: Loose) => Object.fromEntries((recap.rows as { key: string; count: number }[]).map((r) => [r.key, r.count]));

describe('MUT-1103 pilot recap (PILOT_END on)', () => {
  it('counts a tester’s records, a co-owner’s on the shared business included, and estimates the time saved', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const creator = await signedIn(h);
    const partner = await signedIn(h);
    const studio = await business(h, creator.token);
    await coOwn(h, partner.id, studio);
    await startPilot(h, creator.id);
    minutes(h, 5);

    // Two scanned receipts (one also captured from a share: an extra, not an entry), by the creator and by the co-owner.
    await scanned(h, studio, creator.id, { captureSource: 'share' });
    await scanned(h, studio, partner.id);
    // Three entries without a receipt, one with a supplier allocation number.
    await h.store.expenses.create(expense(studio, creator.id), h.clock.now);
    await h.store.expenses.create(expense(studio, creator.id), h.clock.now);
    await h.store.expenses.create(expense(studio, partner.id, { allocationNumber: '123456789' }), h.clock.now);
    // One conversion.
    await h.store.conversions.create({ organizationId: studio, occurredOn: '2026-10-27', amountMinor: 100n, currency: 'USD', toAmountMinor: 360n, toCurrency: 'ILS', notes: null, createdByUserId: creator.id }, h.clock.now);
    minutes(h, 1);

    const recap = (await creator.billing()).pilotRecap as Loose;
    expect(rowCounts(recap)).toMatchObject({ receipts: 2, ai_reads: 0, supplier_allocation: 1, entries: 3, quick_capture: 1, conversions: 1, documents: 0, payment_matches: 0 });
    expect(recap.transactions).toBe(2 + 3 + 1); // receipts + entries + conversions
    expect(recap.allocationNumbers).toBe(1);
    // 2 receipts × 150 s + 3 entries × 60 s + 1 quick capture × 60 s + 1 supplier number × 60 s + 1 conversion × 120 s = 720 s = 12 minutes.
    expect(recap.minutesSaved).toBe(12);
    expect(new Date(recap.from).getTime()).toBeLessThan(new Date(recap.to).getTime());
    // Starter allows one business and no partner: the studio is within it, the co-owner is not.
    expect(recap.starterDrops).toEqual([
      { key: 'partners', used: 1, starterCap: 0 },
    ]);
  });

  it('counts only the pilot period: nothing before the start, nothing after the end', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const tester = await signedIn(h);
    const personal = (await h.store.memberships.listByUser(tester.id))[0]!.organizationId;
    await h.store.conversions.create({ organizationId: personal, occurredOn: '2026-10-27', amountMinor: 1n, currency: 'USD', toAmountMinor: 3n, toCurrency: 'ILS', notes: null, createdByUserId: tester.id }, h.clock.now);
    minutes(h, 10);
    await startPilot(h, tester.id, 1);
    minutes(h, 10);
    await h.store.conversions.create({ organizationId: personal, occurredOn: '2026-10-27', amountMinor: 1n, currency: 'USD', toAmountMinor: 3n, toCurrency: 'ILS', notes: null, createdByUserId: tester.id }, h.clock.now);
    expect(rowCounts((await tester.billing()).pilotRecap)).toMatchObject({ conversions: 1 });

    // After the end (in the grace) the window stops at the end: a later record is not counted.
    minutes(h, 25 * 60);
    await h.store.conversions.create({ organizationId: personal, occurredOn: '2026-10-28', amountMinor: 1n, currency: 'USD', toAmountMinor: 3n, toCurrency: 'ILS', notes: null, createdByUserId: tester.id }, h.clock.now);
    // A day on, the first session has ended: sign in again.
    const token = await passwordSignIn(h, tester.email, tester.password);
    const billing = (await read(await get(h, '/v1/billing', token))) as Loose;
    expect(billing.pilot).toBeNull();
    expect(rowCounts(billing.pilotRecap)).toMatchObject({ conversions: 1 });
  });

  it('is null without a pilot, and absent for a co-owner who has none of their own', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const creator = await signedIn(h);
    const partner = await signedIn(h);
    const studio = await business(h, creator.token);
    await coOwn(h, partner.id, studio);
    await startPilot(h, creator.id);
    expect((await partner.billing()).pilotRecap).toBeNull();
    const nobody = await signedIn(h);
    expect((await nobody.billing()).pilotRecap).toBeNull();
  });
});

describe('MUT-1103 PILOT_END off: today’s shape', () => {
  it('GET /v1/billing has no `pilotRecap` key, with or without a pilot', async () => {
    const h = harness();
    const tester = await signedIn(h);
    await startPilot(h, tester.id);
    const billing = await tester.billing();
    expect(billing.pilot).not.toBeNull();
    expect(billing).not.toHaveProperty('pilotRecap');
  });
});

describe('MUT-1103 older clients', () => {
  it('with the flag on the only new top-level keys are `pilotRecap` and `sharedPilotRecap`; every other key keeps its value', async () => {
    const off = harness();
    const on = harness();
    on.store.setPilotEnd(true);
    const [a, b] = [await signedIn(off), await signedIn(on)];
    await startPilot(off, a.id);
    await startPilot(on, b.id);
    const before = (await a.billing()) as Loose;
    const after = (await b.billing()) as Loose;
    const extra = Object.keys(after).filter((k) => !(k in before));
    expect(extra).toEqual(['pilotRecap', 'sharedPilotRecap']);
    expect(Object.keys(before).filter((k) => !(k in after))).toEqual([]);
  });
});

describe('MUT-1215 a co-owner’s shared pilot recap', () => {
  it('shows the creator’s pilot over the businesses the two share, and nothing of the creator’s other businesses', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const creator = await signedIn(h);
    const partner = await signedIn(h);
    const studio = await business(h, creator.token);
    const other = await business(h, creator.token);
    await coOwn(h, partner.id, studio);
    const grant = await startPilot(h, creator.id);
    minutes(h, 5);
    await scanned(h, studio, creator.id);
    await scanned(h, studio, partner.id);
    await h.store.expenses.create(expense(studio, partner.id), h.clock.now);
    await h.store.expenses.create(expense(other, creator.id), h.clock.now);
    await h.store.expenses.create(expense(other, creator.id), h.clock.now);
    minutes(h, 1);

    const billing = await partner.billing();
    const shared = billing.sharedPilotRecap as Loose;
    expect(billing.pilotRecap).toBeNull();
    expect(rowCounts(shared)).toMatchObject({ receipts: 2, entries: 1 });
    expect(shared.transactions).toBe(3);
    // 2 receipts × 150 s + 1 entry × 60 s = 360 s = 6 minutes.
    expect(shared.minutesSaved).toBe(6);
    expect(shared).toMatchObject({ cohort: 'dec-2026', endsAt: grant.expiresAt, stage: 'd30', starterDrops: [] });
    expect(new Date(shared.from).getTime()).toBeLessThan(new Date(shared.to).getTime());

    // The creator's own recap counts every business of theirs, and they have no shared one.
    const own = await creator.billing();
    expect(rowCounts(own.pilotRecap)).toMatchObject({ receipts: 2, entries: 3 });
    expect(own.sharedPilotRecap).toBeNull();
  });

  it('is null for a person with no co-owned business or whose creator has no pilot, and for a co-owner who also holds their own pilot', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const creator = await signedIn(h);
    const partner = await signedIn(h);
    const nobody = await signedIn(h);
    const studio = await business(h, creator.token);
    await coOwn(h, partner.id, studio);
    expect((await partner.billing()).sharedPilotRecap).toBeNull();
    expect((await nobody.billing()).sharedPilotRecap).toBeNull();
    await startPilot(h, creator.id);
    await startPilot(h, partner.id);
    const mine = await partner.billing();
    expect(mine.pilotRecap).not.toBeNull();
    expect(mine.sharedPilotRecap).toBeNull();
  });

  it('follows the creator through the grace and ends 30 days after the pilot', async () => {
    const h = harness();
    h.store.setPilotEnd(true);
    const creator = await signedIn(h);
    const partner = await signedIn(h);
    const studio = await business(h, creator.token);
    await coOwn(h, partner.id, studio);
    await startPilot(h, creator.id, 1);
    await h.store.expenses.create(expense(studio, partner.id), h.clock.now);
    minutes(h, 2 * 24 * 60);
    const graceToken = await passwordSignIn(h, partner.email, partner.password);
    const inGrace = (await read(await get(h, '/v1/billing', graceToken))) as Loose;
    expect(inGrace.sharedPilotRecap).toMatchObject({ stage: 'grace' });
    expect(rowCounts(inGrace.sharedPilotRecap)).toMatchObject({ entries: 1 });

    minutes(h, 32 * 24 * 60);
    const lateToken = await passwordSignIn(h, partner.email, partner.password);
    expect(((await read(await get(h, '/v1/billing', lateToken))) as Loose).sharedPilotRecap).toBeNull();
  });

  it('is absent with PILOT_END off', async () => {
    const h = harness();
    const creator = await signedIn(h);
    const partner = await signedIn(h);
    const studio = await business(h, creator.token);
    await coOwn(h, partner.id, studio);
    await startPilot(h, creator.id);
    expect(await partner.billing()).not.toHaveProperty('sharedPilotRecap');
  });
});
