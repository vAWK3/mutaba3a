import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PLAN_LIMITS } from '../../../billing/plans.js';
import { LIMIT_FIELDS, validateTable } from '../../../billing/plan-limits.js';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import { hardCapOf } from '../../../usage/caps.js';
import { meterOf } from '../../../usage/kinds.js';
import { RECEIPT_AI_CONSENT_VERSION } from '../consent.js';
import { loadReceiptAiGate, receiptAiGate, type ReceiptAiGateContext } from '../gate.js';
import { meterAiCategory, meterAiRead } from '../meter.js';
import { aiAvailableFrom, receiptAiView } from '../view.js';

/** MUT-1013 (epic MUT-1006): the AI gate, the AI-read cap and meter, and /v1/me's view. */
const NOW = new Date('2026-12-02T08:00:00Z');
const ON = { consentAt: NOW, consentVersion: RECEIPT_AI_CONSENT_VERSION };
const OK: ReceiptAiGateContext = { flagOn: true, uploader: ON, plan: 'solo', used: 0, limit: 100 };

describe('receiptAiGate (AC7, AC8)', () => {
  it.each<[string, Partial<ReceiptAiGateContext>, string | null]>([
    ['every gate passes', {}, null],
    ['the deploy flag off', { flagOn: false }, 'flag_off'],
    ['no uploader (account deleted)', { uploader: null }, 'no_uploader'],
    ['never opted in', { uploader: { consentAt: null, consentVersion: null } }, 'not_opted_in'],
    ['consent under an older version (AC12)', { uploader: { consentAt: NOW, consentVersion: '2026-01' } }, 'not_opted_in'],
    // MUT-1647: Starter reads (3 a week, 18 a month); a Starter row with a limit of 0 is the operator's zero, not "no plan".
    ['Starter with room in both windows (2 of 3 this week, 2 of 18 this month)', { plan: 'starter', used: 2, limit: 18, weekUsed: 2, weekLimit: 3 }, null],
    ['legacy Freelancer', { plan: 'freelancer', limit: null }, 'plan'],
    ['no plan', { plan: 'none', limit: null }, 'plan'],
    ['Malafat-covered, under the Firm cap (MUT-1791 AC1)', { plan: 'malafat', used: 10, limit: 2000 }, null],
    ['Business under the cap', { plan: 'business', used: 499, limit: 500 }, null],
  ])('%s', (_, patch, reason) => {
    const verdict = receiptAiGate({ ...OK, ...patch });
    expect(verdict).toEqual(reason === null ? { ok: true } : { ok: false, reason });
  });

  it.each<[string, Partial<ReceiptAiGateContext>, 'week' | 'month']>([
    ['Malafat-covered, at the Firm cap refuses with cap, not plan (MUT-1791 AC3)', { plan: 'malafat', used: 2000, limit: 2000 }, 'month'],
    ['Firm at the cap', { plan: 'firm', used: 2000, limit: 2000 }, 'month'],
    ['a paid plan with no AI limit', { limit: null }, 'month'],
    ['Starter, 3 of 3 this week (G2)', { plan: 'starter', used: 3, limit: 18, weekUsed: 3, weekLimit: 3 }, 'week'],
    ['Starter, week and month both used: the week is named', { plan: 'starter', used: 18, limit: 18, weekUsed: 3, weekLimit: 3 }, 'week'],
    ['Solo, 100 of 100 this month with room in the week (G3)', { plan: 'solo', used: 100, limit: 100, weekUsed: 4, weekLimit: 100 }, 'month'],
    ['Starter, month used up with room in the week', { plan: 'starter', used: 18, limit: 18, weekUsed: 1, weekLimit: 3 }, 'month'],
  ])('refuses with cap: %s', (_, patch, window) => {
    expect(receiptAiGate({ ...OK, ...patch })).toEqual({ ok: false, reason: 'cap', window });
  });

  it('G4/G5: not opted in is named before the plan and the cap, whatever the windows say', () => {
    const none = { consentAt: null, consentVersion: null };
    expect(receiptAiGate({ ...OK, plan: 'starter', uploader: none, used: 18, limit: 18, weekUsed: 3, weekLimit: 3 })).toEqual({ ok: false, reason: 'not_opted_in' });
    expect(receiptAiGate({ ...OK, plan: 'starter', uploader: { consentAt: NOW, consentVersion: '2026-01' }, limit: 18, weekLimit: 3 })).toEqual({ ok: false, reason: 'not_opted_in' });
  });

  it('G8: loads the month and the week counters of the payer (a Starter profile)', async () => {
    const store = new MemoryLedgerStore();
    const organization = await store.organizations.create({ name: 'Studio', slug: `g8-${Math.random().toString(36).slice(2, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    await store.billing.createGrant({ id: randomUUID(), userId: null, organizationId: organization.id, tier: 'SOLO', reason: 'MUT-1647 test', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });
    await meterAiRead(store, { organization, receiptId: 'g8-a', detail: 'FILL' }, NOW);
    const gate = await loadReceiptAiGate(store, { organization, uploaderUserId: null }, NOW, true);
    expect(gate).toMatchObject({ plan: 'solo', used: 1, limit: 100, weekUsed: 1, weekLimit: 100 });
    // The next week has its own count; the month's carries on.
    const nextWeek = new Date('2026-12-09T08:00:00Z');
    expect(await loadReceiptAiGate(store, { organization, uploaderUserId: null }, nextWeek, true)).toMatchObject({ used: 1, weekUsed: 0 });
  });

  it('the flag off reads nothing', async () => {
    const store = new MemoryLedgerStore();
    const organization = { id: 'o', ownerUserId: 'u', personalOwnerUserId: null } as never;
    expect(await loadReceiptAiGate(store, { organization, uploaderUserId: 'u' }, NOW, false)).toMatchObject({ flagOn: false, uploader: null });
  });
});

describe('the AI-read limit and meter (AC4, AC5, AC6)', () => {
  it('aiReadsPerMonth and aiReadsPerWeek are plan limits: Starter 18 and 3 (MUT-1647), the paid plans their scans and the same weekly', () => {
    expect(LIMIT_FIELDS).toContain('aiReadsPerMonth');
    expect(LIMIT_FIELDS).toContain('aiReadsPerWeek');
    expect(Object.fromEntries(Object.entries(PLAN_LIMITS).map(([plan, l]) => [plan, [l.aiReadsPerMonth, l.aiReadsPerWeek]]))).toEqual({ starter: [18, 3], solo: [100, 100], business: [500, 500], firm: [2000, 2000], accountant: [2000, 2000] });
  });

  it('Starter may read: the old starter-ai-reads rule is gone, and the table is valid', () => {
    expect(validateTable({ ...PLAN_LIMITS, starter: { ...PLAN_LIMITS.starter, aiReadsPerMonth: 20 } })).toEqual([]);
    expect(validateTable(PLAN_LIMITS)).toEqual([]);
  });

  it('AI_READ moves the AI_READS meter; AI_CATEGORY moves none', () => {
    expect(meterOf('AI_READ')).toBe('AI_READS');
    expect(meterOf('AI_CATEGORY')).toBeNull();
  });

  it('AI reads are a hard cap on every plan; the over-cap gift and soft paid caps never lift them', () => {
    expect(hardCapOf('firm', 'AI_READS')).toBe(2000);
    expect(hardCapOf('solo', 'AI_READS', { paidHardCaps: false, giftMeter: null, giftAvailable: false })).toBe(100);
    expect(hardCapOf('business', 'AI_READS', { paidHardCaps: true, giftMeter: 'SCANS', giftAvailable: false })).toBe(500);
    expect(hardCapOf('starter', 'AI_READS')).toBe(18);
    // MUT-1791: a Malafat-covered profile is capped by the Firm row, so the gate has a limit to count against.
    expect(hardCapOf('malafat', 'AI_READS')).toBe(2000);
    expect(hardCapOf('firm', 'SCANS')).toBeNull();
  });

  it('two reads racing at cap − 1 count one; a receipt counts once; a category pick is never refused', async () => {
    const store = new MemoryLedgerStore();
    const [organization] = await seedSoloProfile(store);
    for (let i = 0; i < 99; i += 1) await meterAiRead(store, { organization, receiptId: `r-${i}`, detail: 'FILL' }, NOW);
    const raced = await Promise.all([meterAiRead(store, { organization, receiptId: 'a', detail: 'FILL' }, NOW), meterAiRead(store, { organization, receiptId: 'b', detail: 'RECHECK' }, NOW)]);
    expect(raced.sort()).toEqual(['cap', 'counted']);
    expect(await meterAiRead(store, { organization, receiptId: 'r-0', detail: 'FILL' }, NOW)).toBe('duplicate');
    expect(await meterAiCategory(store, { organization, receiptId: 'c' }, NOW)).toBe('counted');
    const gate = await loadReceiptAiGate(store, { organization, uploaderUserId: null }, NOW, true);
    expect(gate).toMatchObject({ plan: 'solo', used: 100, limit: 100 });
  });
});

describe('/v1/me receiptAi (AC3)', () => {
  const T = new Date('2026-12-14T08:00:00Z');
  const base = { flagOn: true, state: null, available: true, ownPlan: 'solo' as const, used: 0, limit: 100, month: '2026-12', now: T };
  /** MUT-1647: the ask's state after Not now on the start step 3 days ago: review is due. */
  const reviewDue = { receiptAi: { timesShown: 1, windowStartedAt: '2026-12-11T08:00:00.000Z', lastShownAt: '2026-12-11T08:00:00.000Z', used: ['start'], lastAnswer: 'later', hiddenUntil: null, stoppedAt: null } };

  it('MUT-1647: never asked: the start ask is due, no offer, and missedCount 0', () => {
    expect(receiptAiView(base)).toEqual({ on: false, available: true, offer: false, ask: 'start', missedCount: 0, cap: { used: 0, limit: 100, level: 'ok', resetsOn: '2027-01-01', window: 'month' } });
  });

  it('O10: the offer shows exactly when review is the ask due, and not at the cap or once on', () => {
    expect(receiptAiView({ ...base, prompts: reviewDue })).toMatchObject({ ask: 'review', offer: true });
    expect(receiptAiView({ ...base, prompts: reviewDue, used: 100 })).toMatchObject({ ask: null, offer: false });
    expect(receiptAiView({ ...base, prompts: reviewDue, state: { ...ON, offerDismissedVersion: null, backfilledAt: null } })).toMatchObject({ on: true, ask: null, offer: false });
  });

  it('P11: an old "Not now" under this version is not read', () => {
    expect(receiptAiView({ ...base, prompts: reviewDue, state: { consentAt: null, consentVersion: null, offerDismissedVersion: RECEIPT_AI_CONSENT_VERSION, backfilledAt: null } }).offer).toBe(true);
  });

  it('missedCount is said only with the home ask', () => {
    expect(receiptAiView({ ...base, missedCount: 4 }).missedCount).toBe(0);
  });

  it('the flag off, or no paid profile: nothing to show', () => {
    expect(receiptAiView({ ...base, flagOn: false })).toEqual({ on: false, available: false, offer: false, ask: null, missedCount: 0, cap: null });
    expect(receiptAiView({ ...base, available: false, ownPlan: null, limit: null })).toEqual({ on: false, available: false, offer: false, ask: null, missedCount: 0, cap: null });
  });

  it('an accountant with no paid plan of their own, on a client’s paid books: available, no cap line', () => {
    expect(receiptAiView({ ...base, ownPlan: null, limit: null, prompts: reviewDue })).toMatchObject({ available: true, offer: true, cap: null });
  });

  it('available needs a covering Starter, Solo, Business or Firm (MUT-1647)', () => {
    expect(aiAvailableFrom([{ state: 'ACTIVE', tier: 'SOLO' }])).toBe(true);
    expect(aiAvailableFrom([{ state: 'GRACE', tier: 'FIRM' }])).toBe(true);
    expect(aiAvailableFrom([{ state: 'READ_ONLY', tier: 'BUSINESS' }])).toBe(false);
    expect(aiAvailableFrom([{ state: 'ACTIVE', tier: 'STARTER' }])).toBe(true);
    expect(aiAvailableFrom([{ state: 'ACTIVE', tier: 'FREELANCER' }, { state: 'ACTIVE', tier: null }, { state: 'READ_ONLY', tier: 'STARTER' }])).toBe(false);
  });
});

/** An owner-less firm on Solo (its usage counts to `org:<id>`). */
async function seedSoloProfile(store: MemoryLedgerStore) {
  const organization = await store.organizations.create({ name: 'Firm', slug: `ai-${Math.random().toString(36).slice(2, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  await store.billing.createGrant({ id: randomUUID(), userId: null, organizationId: organization.id, tier: 'SOLO', reason: 'MUT-1013 test', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });
  return [organization] as const;
}
