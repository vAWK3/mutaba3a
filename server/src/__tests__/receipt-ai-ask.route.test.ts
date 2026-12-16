import { describe, expect, it } from 'vitest';
import { DEFAULT_MOMENTS_BUDGET } from '../moments/budget.js';
import type { ReceiptSuggestion } from '../repositories/ports.js';
import { ADMIN, get, harness, json, passwordSignIn, person, read, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1647 (brief §4.1 S4, §5; test plan O5, O8-O11, P14, P17, API1-API3): the AI reading ask on the wire.
 * `GET /v1/me` `receiptAi.ask` and `missedCount`, the answer route's `approach`, PUT /v1/me/receipt-ai's `at` and
 * `approach`, and the old offer folded into approach (b).
 */
const DAY = 24 * 60 * 60 * 1000;

const put = (h: Harness, token: string, body: unknown) => h.app.request('/v1/me/receipt-ai', json(body, withSession(token), 'PUT'));
const dismiss = (h: Harness, token: string) => h.app.request('/v1/me/receipt-ai/offer-dismissed', json({}, withSession(token)));
const answer = (h: Harness, token: string, body: unknown) => h.app.request('/v1/me/prompts/receiptAi/answer', json(body, withSession(token)));
const me = async (h: Harness, token: string): Promise<Loose> => read(await get(h, '/v1/me', token));
const agree = (h: Harness, token: string) => h.app.request('/v1/me/consents/receipt_ai', json({ version: 2, choice: 'yes', source: 'prompt', surface: 'portal' }, withSession(token), 'PUT'));
/** Moves the clock and signs in again (a session does not outlive the jump). */
async function later(h: Harness, p: { email: string; password: string; token: string }, days: number) {
  h.clock.now = new Date(h.clock.now.getTime() + days * DAY);
  p.token = await passwordSignIn(h, p.email, p.password);
}

async function signedIn(h: Harness, tier: 'SOLO' | null = 'SOLO') {
  const p = await person(h);
  if (tier) expect((await h.app.request('/admin/v1/billing/grants', json({ userId: p.id, tier, reason: 'MUT-1647 test' }, ADMIN))).status).toBe(201);
  const token = await passwordSignIn(h, p.email, p.password);
  const [membership] = await h.store.memberships.listByUser(p.id);
  return { ...p, token, organizationId: membership!.organizationId };
}

const NO_VENDOR: ReceiptSuggestion = {
  readerVersion: 'server-ocr-1',
  date: { value: '2026-10-20', source: 'ocr', confidence: 0.9 },
  totalMinor: { value: '18490', source: 'ocr', confidence: 0.95 },
  currency: { value: 'ILS', source: 'ocr', confidence: 0.9 },
};
const COMPLETE: ReceiptSuggestion = { ...NO_VENDOR, vendorName: { value: 'Shufersal', source: 'ocr', confidence: 0.9 } };

async function uploaded(h: Harness, owner: { id: string; organizationId: string }, suggested: ReceiptSuggestion | null, daysAgo = 0) {
  const at = new Date(h.clock.now.getTime() - daysAgo * DAY);
  const created = await h.store.expenseReceipts.create(
    { organizationId: owner.organizationId, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 100, receivedOn: '2026-10-27', suggested, uploadedByUserId: owner.id, requestId: null },
    at,
  );
  await h.store.expenseReceipts.complete(owner.organizationId, created.id, at);
}

describe('GET /v1/me receiptAi.ask', () => {
  it('O8/API1: a person never asked, AI off: start; offer false; missedCount 0', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    expect((await me(h, p.token)).receiptAi).toMatchObject({ on: false, available: true, ask: 'start', offer: false, missedCount: 0 });
  });

  it('O9: AI on: ask null', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    await agree(h, p.token);
    expect((await put(h, p.token, { on: true })).status).toBe(200);
    expect((await me(h, p.token)).receiptAi).toMatchObject({ on: true, ask: null, offer: false });
  });

  it('P12: no plan with AI reads, or the flag off: ask null', async () => {
    const off = harness();
    const a = await signedIn(off);
    expect((await me(off, a.token)).receiptAi).toMatchObject({ ask: null, missedCount: 0 });
  });
});

describe('POST /v1/me/prompts/receiptAi/answer', () => {
  it('Not now on start; 3 days later review is due and offer is true for old clients (O10)', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    const res = await answer(h, p.token, { answer: 'later', approach: 'start' });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ timesShown: 1, lastAnswer: 'later' });
    expect((await me(h, p.token)).receiptAi).toMatchObject({ ask: null, offer: false });
    await later(h, p, 3);
    expect((await me(h, p.token)).receiptAi).toMatchObject({ ask: 'review', offer: true });
  });

  it('API3/P14: approach required for later and accept, must be the due one (409 ASK_NOT_DUE, nothing spent), and only later/accept', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    expect((await answer(h, p.token, { answer: 'later' })).status).toBe(422);
    expect((await answer(h, p.token, { answer: 'fewer', approach: 'start' })).status).toBe(422);
    expect((await answer(h, p.token, { answer: 'turn_off', approach: 'start' })).status).toBe(422);
    const stale = await answer(h, p.token, { answer: 'later', approach: 'home' });
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.code).toBe('ASK_NOT_DUE');
    expect((await me(h, p.token)).receiptAi.ask).toBe('start');
  });

  it('O11/P5: home is due 14 days after review, with the count of the person’s receipts that missed a field in 30 days', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    await answer(h, p.token, { answer: 'later', approach: 'start' });
    await later(h, p, 3);
    expect((await answer(h, p.token, { answer: 'later', approach: 'review' })).status).toBe(200);
    await later(h, p, 14);
    await uploaded(h, p, NO_VENDOR, 1);
    await uploaded(h, p, null, 2);
    await uploaded(h, p, COMPLETE, 1);
    await uploaded(h, p, NO_VENDOR, 31);
    expect((await me(h, p.token)).receiptAi).toMatchObject({ ask: 'home', missedCount: 2 });
    await answer(h, p.token, { answer: 'later', approach: 'home' });
    await later(h, p, 200);
    expect((await me(h, p.token)).receiptAi).toMatchObject({ ask: null, missedCount: 0 });
  });
});

describe('PUT /v1/me/receipt-ai with at and approach', () => {
  it('O1/API2: Agree from the start step records accept on the ask and audits at and approach', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    await agree(h, p.token);
    const res = await put(h, p.token, { on: true, at: 'onboarding', approach: 'start' });
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ on: true, ask: null });
    const prompts = (await h.store.reminders.userPromptsOf(p.id)) as Loose;
    expect(prompts.receiptAi).toMatchObject({ timesShown: 1, lastAnswer: 'accept', used: ['start'] });
    const audit = (await h.store.audit.list(p.organizationId, {}, { limit: 10, cursor: null })).items.find((e) => e.action === 'user.receipt_ai_changed');
    expect(audit?.metadata).toMatchObject({ on: true, at: 'onboarding', approach: 'start' });
  });

  it('API2: an unknown at or approach is 422', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    expect((await put(h, p.token, { on: true, at: 'somewhere' })).status).toBe(422);
    expect((await put(h, p.token, { on: true, approach: 'elsewhere' })).status).toBe(422);
  });

  it('O5/P8: turning off in Settings records turn_off (no show spent); nothing for 30 days, then the next approach', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    await agree(h, p.token);
    await put(h, p.token, { on: true, at: 'onboarding', approach: 'start' });
    await later(h, p, 2);
    expect((await put(h, p.token, { on: false, at: 'settings' })).status).toBe(200);
    const prompts = (await h.store.reminders.userPromptsOf(p.id)) as Loose;
    expect(prompts.receiptAi).toMatchObject({ timesShown: 1, lastAnswer: 'turn_off' });
    expect((await me(h, p.token)).receiptAi).toMatchObject({ on: false, ask: null });
    await later(h, p, 29);
    expect((await me(h, p.token)).receiptAi.ask).toBeNull();
    await later(h, p, 1);
    expect((await me(h, p.token)).receiptAi.ask).toBe('review');
    // The agreement is kept (ADR-386): a later yes turns it on without asking the agreement again.
    expect((await put(h, p.token, { on: true, at: 'prompt', approach: 'review' })).status).toBe(200);
  });

  it('a stale approach still turns AI on and spends nothing', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    await agree(h, p.token);
    expect((await put(h, p.token, { on: true, at: 'prompt', approach: 'home' })).status).toBe(200);
    expect(((await h.store.reminders.userPromptsOf(p.id)) as Loose | null)?.receiptAi).toBeUndefined();
  });
});

describe('the old review offer folded into approach (b)', () => {
  it('P17: offer-dismissed records later on review when review is due, and changes nothing otherwise', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    expect((await dismiss(h, p.token)).status).toBe(200);
    expect(((await h.store.reminders.userPromptsOf(p.id)) as Loose | null)?.receiptAi).toBeUndefined();
    await answer(h, p.token, { answer: 'later', approach: 'start' });
    await later(h, p, 3);
    const res = await dismiss(h, p.token);
    expect(await read(res)).toMatchObject({ offer: false, ask: null });
    expect(((await h.store.reminders.userPromptsOf(p.id)) as Loose).receiptAi).toMatchObject({ timesShown: 2, used: ['start', 'review'] });
  });
});

describe('P15: the three moments through the arbiter (GET /v1/me/moments/next)', () => {
  const ENGINE = { engine: true, budget: DEFAULT_MOMENTS_BUDGET };
  const OTHERS = 'consent.usage_analytics,tip.scan,tip.malafat,tip.co_owners,tip.tax_authority,tip.claude,tip.invoicing,ask.invite_accountant';
  const nextMoment = async (h: Harness, token: string): Promise<string | null> => {
    const res = await h.app.request(`/v1/me/moments/next?surface=portal&slot=idle&entry=app&exclude=${OTHERS}`, { headers: withSession(token) });
    expect(res.status).toBe(200);
    return ((await read(res)).moment as { id: string } | null)?.id ?? null;
  };
  const momentAnswer = (h: Harness, token: string, momentId: string, value: 'later' | 'accept') =>
    h.app.request('/v1/me/moments/events', json({ events: [{ clientEventId: `evt-${Math.random().toString(36).slice(2, 12)}`, momentId, kind: 'answered', answer: value, channel: 'portal', at: h.clock.now.toISOString() }] }, withSession(token)));

  it('start first; its Not now through the moment spends start; home later picks up the count; one at a time', async () => {
    const h = harness({ receiptAi: true, moments: ENGINE });
    const p = await signedIn(h);
    expect(await nextMoment(h, p.token)).toBe('ask.receipt_ai_start');
    expect((await momentAnswer(h, p.token, 'ask.receipt_ai_start', 'later')).status).toBe(200);
    expect(((await h.store.reminders.userPromptsOf(p.id)) as Loose).receiptAi).toMatchObject({ timesShown: 1, used: ['start'] });
    await later(h, p, 3);
    // Review is due now, but it is the review's own line, never an interrupting moment.
    expect(await nextMoment(h, p.token)).toBeNull();
    await later(h, p, 31);
    expect(await nextMoment(h, p.token)).toBe('ask.receipt_ai_home');
  });

  it('nothing while RECEIPT_AI is off', async () => {
    const h = harness({ moments: ENGINE });
    const p = await signedIn(h);
    expect(await nextMoment(h, p.token)).toBeNull();
  });
});
