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
    ['Starter (or downgraded to it, consent kept)', { plan: 'starter', limit: 0 }, 'plan'],
    ['legacy Freelancer', { plan: 'freelancer', limit: null }, 'plan'],
    ['no plan', { plan: 'none', limit: null }, 'plan'],
    ['Malafat-covered, under the Firm cap (MUT-1791 AC1)', { plan: 'malafat', used: 10, limit: 2000 }, null],
    ['Malafat-covered, at the Firm cap refuses with cap, not plan (MUT-1791 AC3)', { plan: 'malafat', used: 2000, limit: 2000 }, 'cap'],
    ['Business under the cap', { plan: 'business', used: 499, limit: 500 }, null],
    ['Firm at the cap', { plan: 'firm', used: 2000, limit: 2000 }, 'cap'],
    ['a paid plan with no AI limit', { limit: null }, 'cap'],
  ])('%s', (_, patch, reason) => {
    const verdict = receiptAiGate({ ...OK, ...patch });
    expect(verdict).toEqual(reason === null ? { ok: true } : { ok: false, reason });
  });

  it('the flag off reads nothing', async () => {
    const store = new MemoryLedgerStore();
    const organization = { id: 'o', ownerUserId: 'u', personalOwnerUserId: null } as never;
    expect(await loadReceiptAiGate(store, { organization, uploaderUserId: 'u' }, NOW, false)).toMatchObject({ flagOn: false, uploader: null });
  });
});

describe('the AI-read limit and meter (AC4, AC5, AC6)', () => {
  it('aiReadsPerMonth is a plan limit: Starter 0, the paid plans provisional = their scans', () => {
    expect(LIMIT_FIELDS).toContain('aiReadsPerMonth');
    expect(Object.fromEntries(Object.entries(PLAN_LIMITS).map(([plan, l]) => [plan, l.aiReadsPerMonth]))).toEqual({ starter: 0, solo: 100, business: 500, firm: 2000, accountant: 2000 });
  });

  it('Starter must keep 0 AI reads; 0 is otherwise in range', () => {
    expect(validateTable({ ...PLAN_LIMITS, starter: { ...PLAN_LIMITS.starter, aiReadsPerMonth: 1 } })).toContainEqual({ plan: 'starter', field: 'aiReadsPerMonth', reason: 'starter-ai-reads' });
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
    expect(hardCapOf('starter', 'AI_READS')).toBe(0);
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
  const base = { flagOn: true, state: null, available: true, ownPlan: 'solo' as const, used: 0, limit: 100, month: '2026-12' };

  it('offered while available, off, not dismissed and under the cap', () => {
    expect(receiptAiView(base)).toEqual({ on: false, available: true, offer: true, cap: { used: 0, limit: 100, level: 'ok', resetsOn: '2027-01-01' } });
  });

  it('no offer at the cap, once on, or once "Not now" under this version', () => {
    expect(receiptAiView({ ...base, used: 100 }).offer).toBe(false);
    expect(receiptAiView({ ...base, state: { ...ON, offerDismissedVersion: null, backfilledAt: null } })).toMatchObject({ on: true, offer: false });
    expect(receiptAiView({ ...base, state: { consentAt: null, consentVersion: null, offerDismissedVersion: RECEIPT_AI_CONSENT_VERSION, backfilledAt: null } }).offer).toBe(false);
  });

  it('the flag off, or no paid profile: nothing to show', () => {
    expect(receiptAiView({ ...base, flagOn: false })).toEqual({ on: false, available: false, offer: false, cap: null });
    expect(receiptAiView({ ...base, available: false, ownPlan: null, limit: null })).toEqual({ on: false, available: false, offer: false, cap: null });
  });

  it('an accountant with no paid plan of their own, on a client’s paid books: available, no cap line', () => {
    expect(receiptAiView({ ...base, ownPlan: null, limit: null })).toMatchObject({ available: true, offer: true, cap: null });
  });

  it('available needs a covering Solo, Business or Firm', () => {
    expect(aiAvailableFrom([{ state: 'ACTIVE', tier: 'SOLO' }])).toBe(true);
    expect(aiAvailableFrom([{ state: 'GRACE', tier: 'FIRM' }])).toBe(true);
    expect(aiAvailableFrom([{ state: 'READ_ONLY', tier: 'BUSINESS' }])).toBe(false);
    expect(aiAvailableFrom([{ state: 'ACTIVE', tier: 'STARTER' }, { state: 'ACTIVE', tier: 'FREELANCER' }, { state: 'ACTIVE', tier: null }])).toBe(false);
  });
});

/** An owner-less firm on Solo (its usage counts to `org:<id>`). */
async function seedSoloProfile(store: MemoryLedgerStore) {
  const organization = await store.organizations.create({ name: 'Firm', slug: `ai-${Math.random().toString(36).slice(2, 8)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  await store.billing.createGrant({ id: randomUUID(), userId: null, organizationId: organization.id, tier: 'SOLO', reason: 'MUT-1013 test', expiresAt: null, grantedBy: 'admin', at: NOW, audit: [] });
  return [organization] as const;
}
