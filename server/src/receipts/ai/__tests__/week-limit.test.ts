import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../repositories/memory.js';
import { loadReceiptAiGate, receiptAiGate } from '../gate.js';
import { noteAiLimitReached, type AiLimitReachedEvent } from '../limit-reached.js';
import { meterAiReadIn } from '../meter.js';
import { receiptAiView, receiptAiViewFor } from '../view.js';
import { RECEIPT_AI_CONSENT_VERSION } from '../consent.js';

/**
 * MUT-1647 (Basel 2026-12-14): the weekly AI-read limit end to end on the memory store: a Starter payer reads 3 a week
 * (18 a month), both windows are checked in one step, the gate and the view say which window, and
 * `ai_read_limit_reached` goes out once per payer per window.
 */
const NOW = new Date('2026-12-16T08:00:00Z'); // a Wednesday; its week starts Sunday 2026-12-13
const NEXT_WEEK = new Date('2026-12-21T08:00:00Z');

async function starter() {
  const store = new MemoryLedgerStore({ starterPlan: true });
  const slug = Math.random().toString(36).slice(2, 10);
  const seed = await store.organizations.create({ name: 'Seed', slug: `seed-${slug}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const { user } = await store.users.create({ email: `owner-${slug}@alpha.ps`, displayName: 'Lina', passwordHash: 'x', locale: 'ar', organizationId: seed.id, personal: { name: 'Personal', slug: `p-${slug}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOW });
  const owned = await store.organizations.createOwned(user.id, { name: 'Alpha', slug: `alpha-${slug}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: NOW }, 10, { actorId: user.id, requestId: 'mut1647' });
  if (owned.kind !== 'created') throw new Error(owned.kind);
  await store.users.setReceiptAi(user.id, { version: RECEIPT_AI_CONSENT_VERSION }, NOW, []);
  const organization = owned.organization;
  const read = (id: string, at = NOW) => meterAiReadIn(store, { organization, receiptId: id, detail: 'FILL' }, at);
  return { store, organization, user, read };
}

describe('M1-M3: a Starter payer meters 3 a week and 18 a month in one step', () => {
  it('counts three reads in the week and refuses the fourth with window week, writing nothing', async () => {
    const t = await starter();
    for (const id of ['a', 'b', 'c']) expect(await t.read(id)).toEqual({ result: 'counted' });
    expect(await t.read('d')).toEqual({ result: 'cap', window: 'week' });
    const gate = await loadReceiptAiGate(t.store, { organization: t.organization, uploaderUserId: t.user.id }, NOW, true);
    expect(gate).toMatchObject({ plan: 'starter', used: 3, limit: 18, weekUsed: 3, weekLimit: 3 });
    expect(receiptAiGate(gate)).toEqual({ ok: false, reason: 'cap', window: 'week' });
    // Nothing was written for the refused read: it counts when the next week opens, and the month carries on.
    expect(await t.read('d', NEXT_WEEK)).toEqual({ result: 'counted' });
    expect(await t.read('a', NEXT_WEEK)).toEqual({ result: 'duplicate' });
  });

  it('two reads racing at 2 of 3 count one and refuse the other', async () => {
    const t = await starter();
    await t.read('a');
    await t.read('b');
    const raced = await Promise.all([t.read('c'), t.read('d')]);
    expect(raced.map((r) => r.result).sort()).toEqual(['cap', 'counted']);
  });

  it('each week has its own 3 while the month adds them up', async () => {
    const t = await starter();
    for (const [i, day] of ['2026-12-01', '2026-12-08', '2026-12-15'].entries()) {
      for (let k = 0; k < 3; k += 1) expect((await t.read(`w${i}-${k}`, new Date(`${day}T08:00:00Z`))).result).toBe('counted');
    }
    const gate = await loadReceiptAiGate(t.store, { organization: t.organization, uploaderUserId: t.user.id }, new Date('2026-12-15T09:00:00Z'), true);
    expect(gate).toMatchObject({ used: 9, limit: 18, weekUsed: 3, weekLimit: 3 });
  });
});

describe('O6/O7: /v1/me receiptAi.cap names the window with less room', () => {
  it('a Starter person: the week, with the next Sunday as the reset day', async () => {
    const t = await starter();
    await t.read('a');
    const view = await receiptAiViewFor(t.store, t.user.id, NOW, true);
    expect(view).toMatchObject({ on: true, available: true, cap: { used: 1, limit: 3, window: 'week', resetsOn: '2026-12-20', level: 'near' } });
  });

  it('the pure view: a paid plan whose week equals its month reads month; a smaller week reads week', () => {
    const base = { flagOn: true, state: null, available: true, ownPlan: 'solo' as const, used: 5, limit: 100, month: '2026-12', weekUsed: 5, weekLimit: 100, week: '2026-12-13' };
    expect(receiptAiView(base).cap).toMatchObject({ window: 'month', used: 5, limit: 100, resetsOn: '2027-01-01' });
    expect(receiptAiView({ ...base, ownPlan: 'starter', limit: 18, weekLimit: 3, weekUsed: 2 }).cap).toEqual({ used: 2, limit: 3, level: 'nudge', resetsOn: '2026-12-20', window: 'week' });
  });

  it('O10: no offer at the weekly cap, as at the monthly one', () => {
    const view = receiptAiView({ flagOn: true, state: null, available: true, ownPlan: 'starter', used: 3, limit: 18, month: '2026-12', weekUsed: 3, weekLimit: 3, week: '2026-12-13' });
    expect(view.offer).toBe(false);
    expect(view.cap).toMatchObject({ window: 'week', level: 'at_cap' });
  });
});

describe('A1-A4: ai_read_limit_reached once per payer per window', () => {
  const note = async (t: Awaited<ReturnType<typeof starter>>, window: 'week' | 'month', at: Date, sent: AiLimitReachedEvent[]) =>
    noteAiLimitReached({ store: t.store, events: { aiReadLimitReached: (e) => void sent.push(e) } }, { organization: t.organization, window, now: at });

  it('sends the first refusal of the week, none for the second in the same week, one again the next week', async () => {
    const t = await starter();
    const sent: AiLimitReachedEvent[] = [];
    await note(t, 'week', NOW, sent);
    await note(t, 'week', new Date('2026-12-18T08:00:00Z'), sent);
    expect(sent).toEqual([{ plan: 'starter', window: 'week' }]);
    await note(t, 'week', NEXT_WEEK, sent);
    expect(sent).toEqual([{ plan: 'starter', window: 'week' }, { plan: 'starter', window: 'week' }]);
  });

  it('the month window is its own: one more once, then none', async () => {
    const t = await starter();
    const sent: AiLimitReachedEvent[] = [];
    await note(t, 'week', NOW, sent);
    await note(t, 'month', NOW, sent);
    await note(t, 'month', NEXT_WEEK, sent);
    expect(sent.map((e) => e.window)).toEqual(['week', 'month']);
  });

  it('carries the plan and the window only, and never fails the read when the store does', async () => {
    const t = await starter();
    const sent: AiLimitReachedEvent[] = [];
    await note(t, 'week', NOW, sent);
    expect(Object.keys(sent[0]!).sort()).toEqual(['plan', 'window']);
    const broken = { ...t.store, usage: { ...t.store.usage, record: () => Promise.reject(new Error('down')) } } as unknown as typeof t.store;
    await expect(noteAiLimitReached({ store: broken, events: { aiReadLimitReached: () => undefined } }, { organization: t.organization, window: 'week', now: NOW })).resolves.toBeUndefined();
    void randomUUID;
  });
});
