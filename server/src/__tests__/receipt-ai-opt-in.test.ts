import { describe, expect, it } from 'vitest';
import { RECEIPT_AI_CONSENT_VERSION } from '../receipts/ai/consent.js';
import { meterAiRead } from '../receipts/ai/meter.js';
import type { ReceiptAiRequester } from '../receipts/ai/opt-in.js';
import type { ReceiptSuggestion } from '../repositories/ports.js';
import { ADMIN, get, harness, json, passwordSignIn, person, read, SAME_ORIGIN, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1013 (epic MUT-1006): the person's AI receipt reading switch (PUT /v1/me/receipt-ai), the review offer's
 * "Not now", `receiptAi` on GET /v1/me, the one-time 30-day backfill and the review offer's `readFirst`.
 */
const DAY = 24 * 60 * 60 * 1000;

function recordingRequester(): ReceiptAiRequester & { calls: string[][] } {
  const calls: string[][] = [];
  return { calls, requestAiReads: async (ids) => (calls.push([...ids]), [...ids]) };
}

const put = (h: Harness, token: string, body: unknown) => h.app.request('/v1/me/receipt-ai', json(body, withSession(token), 'PUT'));
const dismiss = (h: Harness, token: string) => h.app.request('/v1/me/receipt-ai/offer-dismissed', json({}, withSession(token)));
const me = async (h: Harness, token: string): Promise<Loose> => read(await get(h, '/v1/me', token));
/** MUT-1253: the AI reading agreement (consent `receipt_ai`), answered through the consent engine. */
const answerAgreement = (h: Harness, token: string, choice: 'yes' | 'no' = 'yes') =>
  h.app.request('/v1/me/consents/receipt_ai', json({ version: 2, choice, source: 'settings', surface: 'portal' }, withSession(token), 'PUT'));

async function signedIn(h: Harness, tier: 'SOLO' | 'BUSINESS' | 'FIRM' | null = 'SOLO', agreed = true) {
  const p = await person(h);
  if (tier) expect((await h.app.request('/admin/v1/billing/grants', json({ userId: p.id, tier, reason: 'MUT-1013 test' }, ADMIN))).status).toBe(201);
  const token = await passwordSignIn(h, p.email, p.password);
  if (agreed) expect((await answerAgreement(h, token)).status).toBe(200);
  const [membership] = await h.store.memberships.listByUser(p.id);
  return { ...p, token, organizationId: membership!.organizationId };
}

/** A READY To-review receipt the person uploaded, created at the harness clock (moved back `daysAgo`). */
async function toReview(h: Harness, owner: { id: string; organizationId: string }, suggested: ReceiptSuggestion | null, daysAgo = 0) {
  const at = new Date(h.clock.now.getTime() - daysAgo * DAY);
  const created = await h.store.expenseReceipts.create(
    { organizationId: owner.organizationId, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 100, receivedOn: '2026-10-27', suggested, uploadedByUserId: owner.id, requestId: null },
    at,
  );
  await h.store.expenseReceipts.complete(owner.organizationId, created.id, at);
  return created.id;
}

const COMPLETE: ReceiptSuggestion = {
  readerVersion: 'server-ocr-1',
  date: { value: '2026-10-20', source: 'ocr', confidence: 0.9 },
  totalMinor: { value: '18490', source: 'ocr', confidence: 0.95 },
  currency: { value: 'ILS', source: 'ocr', confidence: 0.9 },
  vendorName: { value: 'Shufersal', source: 'ocr', confidence: 0.9 },
};
const NO_VENDOR: ReceiptSuggestion = { ...COMPLETE, vendorName: undefined };

describe('MUT-1013 GET /v1/me receiptAi', () => {
  it('a paid person: available, off, offered, their own cap', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h, 'SOLO');
    expect((await me(h, p.token)).receiptAi).toEqual({ on: false, available: true, offer: true, cap: { used: 0, limit: 100, level: 'ok', resetsOn: '2026-11-01', window: 'month' } });
  });

  it('with RECEIPT_AI off on the server: not available, no offer, no cap', async () => {
    const h = harness();
    const p = await signedIn(h, 'SOLO');
    expect((await me(h, p.token)).receiptAi).toEqual({ on: false, available: false, offer: false, cap: null });
  });
});

describe('MUT-1013 PUT /v1/me/receipt-ai', () => {
  it('on records the consent time and version and audits it in every profile; off clears it', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h, 'BUSINESS');
    const on = await put(h, p.token, { on: true });
    expect(on.status).toBe(200);
    expect(await read(on)).toMatchObject({ on: true, available: true, offer: false });
    expect(await h.store.users.receiptAiOf(p.id)).toMatchObject({ consentAt: h.clock.now, consentVersion: RECEIPT_AI_CONSENT_VERSION });
    const audit = (await h.store.audit.list(p.organizationId, {}, { limit: 10, cursor: null })).items.filter((e) => e.action === 'user.receipt_ai_changed');
    expect(audit.map((e) => e.metadata)).toEqual([{ on: true, consentVersion: RECEIPT_AI_CONSENT_VERSION }]);

    expect(await read(await put(h, p.token, { on: false }))).toMatchObject({ on: false });
    expect(await h.store.users.receiptAiOf(p.id)).toMatchObject({ consentAt: null, consentVersion: null });
    const after = (await h.store.audit.list(p.organizationId, {}, { limit: 10, cursor: null })).items.filter((e) => e.action === 'user.receipt_ai_changed');
    expect(after).toHaveLength(2);
  });

  it('a repeat changes nothing and writes no second audit row', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    await put(h, p.token, { on: true });
    const first = (await h.store.users.receiptAiOf(p.id))!.consentAt;
    h.clock.now = new Date(h.clock.now.getTime() + 60_000);
    await put(h, p.token, { on: true });
    expect((await h.store.users.receiptAiOf(p.id))!.consentAt).toEqual(first);
    expect((await h.store.audit.list(p.organizationId, {}, { limit: 10, cursor: null })).items.filter((e) => e.action === 'user.receipt_ai_changed')).toHaveLength(1);
  });

  it('MUT-1647 O1/O6: a Starter person turns AI on with the agreement; their cap is 3 a week, resetting on the next Sunday', async () => {
    const h = harness({ receiptAi: true, openSignup: true });
    const p = await signedIn(h, null);
    expect((await me(h, p.token)).receiptAi).toEqual({ on: false, available: true, offer: true, cap: { used: 0, limit: 3, level: 'ok', resetsOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), window: 'week' } });
    expect((await put(h, p.token, { on: true })).status).toBe(200);
    expect(await h.store.users.receiptAiOf(p.id)).toMatchObject({ consentVersion: RECEIPT_AI_CONSENT_VERSION });
    const cap = (await me(h, p.token)).receiptAi.cap;
    expect(new Date(`${cap.resetsOn}T00:00:00Z`).getUTCDay()).toBe(0);
  });

  it('403 PLAN_REQUIRED without Solo, Business or Firm on any profile; turning off still works', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h, null);
    h.clock.now = new Date(h.clock.now.getTime() + 40 * DAY);
    const token = await passwordSignIn(h, p.email, p.password);
    expect((await me(h, token)).receiptAi).toMatchObject({ available: false, offer: false });
    const res = await put(h, token, { on: true });
    expect(res.status).toBe(403);
    expect((await read(res)).error.code).toBe('PLAN_REQUIRED');
    expect((await put(h, token, { on: false })).status).toBe(200);
  });

  it('404 while RECEIPT_AI is off on this server', async () => {
    const h = harness();
    const p = await signedIn(h);
    expect((await put(h, p.token, { on: true })).status).toBe(404);
    expect((await dismiss(h, p.token)).status).toBe(404);
  });

  it('needs the person’s own session (401 without one)', async () => {
    const h = harness({ receiptAi: true });
    expect((await h.app.request('/v1/me/receipt-ai', json({ on: true }, SAME_ORIGIN, 'PUT'))).status).toBe(401);
  });

  it('a downgrade keeps the consent recorded; the switch hides (available false) and comes back on with the plan', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h, 'SOLO');
    await put(h, p.token, { on: true });
    const [grant] = await h.store.billing.listGrants({ userId: p.id });
    await h.app.request(`/admin/v1/billing/grants/${grant!.id}`, { method: 'DELETE', headers: ADMIN });
    h.clock.now = new Date(h.clock.now.getTime() + 40 * DAY);
    const token = await passwordSignIn(h, p.email, p.password);
    expect((await me(h, token)).receiptAi).toMatchObject({ available: false });
    expect(await h.store.users.receiptAiOf(p.id)).toMatchObject({ consentVersion: RECEIPT_AI_CONSENT_VERSION });
    await h.app.request('/admin/v1/billing/grants', json({ userId: p.id, tier: 'SOLO', reason: 'back' }, ADMIN));
    expect((await me(h, token)).receiptAi).toMatchObject({ available: true, on: true });
  });
});

describe('MUT-1013 the review offer', () => {
  it('"Not now" hides the offer for this consent version; the switch still turns it on', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    const res = await dismiss(h, p.token);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ on: false, offer: false, available: true });
    expect((await me(h, p.token)).receiptAi.offer).toBe(false);
    expect(await h.store.users.receiptAiOf(p.id)).toMatchObject({ offerDismissedVersion: RECEIPT_AI_CONSENT_VERSION });
    expect(await read(await put(h, p.token, { on: true }))).toMatchObject({ on: true });
  });

  it('a consent given under an older version reads as off, and an older "Not now" shows the offer again', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    await h.store.users.setReceiptAi(p.id, { version: '2026-01' }, h.clock.now, []);
    await h.store.users.dismissReceiptAiOffer(p.id, '2026-01', h.clock.now);
    expect((await me(h, p.token)).receiptAi).toMatchObject({ on: false, offer: true });
  });

  it('Read from the offer: readFirst must be the person’s own To-review receipt (404 otherwise), and is asked for first', async () => {
    const requester = recordingRequester();
    const h = harness({ receiptAi: true, receiptAiRequester: requester });
    const p = await signedIn(h);
    const other = await signedIn(h);
    const theirs = await toReview(h, other, NO_VENDOR);
    expect((await put(h, p.token, { on: true, readFirst: theirs })).status).toBe(404);
    expect((await put(h, p.token, { on: true, readFirst: '00000000-0000-4000-8000-000000000000' })).status).toBe(404);
    expect(await h.store.users.receiptAiOf(p.id)).toMatchObject({ consentAt: null });

    const older = await toReview(h, p, NO_VENDOR, 3);
    const shown = await toReview(h, p, NO_VENDOR, 0);
    expect((await put(h, p.token, { on: true, readFirst: shown })).status).toBe(200);
    expect(requester.calls).toEqual([[shown, older]]);
  });
});

describe('MUT-1013 the one-time backfill (AC10)', () => {
  it('reads the last 30 days’ To-review receipts that miss date, total or vendor, once, newest first', async () => {
    const requester = recordingRequester();
    const h = harness({ receiptAi: true, receiptAiRequester: requester });
    const p = await signedIn(h);
    const old = await toReview(h, p, NO_VENDOR, 31);
    const complete = await toReview(h, p, COMPLETE, 2);
    const noDate = await toReview(h, p, { ...COMPLETE, date: undefined }, 10);
    const nothing = await toReview(h, p, null, 1);
    await put(h, p.token, { on: true });
    expect(requester.calls).toEqual([[nothing, noDate]]);
    expect(requester.calls.flat()).not.toContain(old);
    expect(requester.calls.flat()).not.toContain(complete);

    await put(h, p.token, { on: false });
    await put(h, p.token, { on: true });
    expect(requester.calls).toHaveLength(1);
  });

  it('stops at the remaining AI reads of the plan', async () => {
    const requester = recordingRequester();
    const h = harness({ receiptAi: true, receiptAiRequester: requester });
    const p = await signedIn(h);
    // 98 of Solo's 100 AI reads already used this month.
    const organization = (await h.store.organizations.getById(p.organizationId))!;
    for (let i = 0; i < 98; i += 1) expect(await meterAiRead(h.store, { organization, receiptId: `seed-${i}`, detail: 'FILL' }, h.clock.now)).toBe('counted');
    for (let i = 0; i < 4; i += 1) await toReview(h, p, NO_VENDOR, i);
    await put(h, p.token, { on: true });
    expect(requester.calls[0]).toHaveLength(2);
  });

  it('MUT-1647 O4: a Starter first turn-on asks for at most the room left in the week and the month (3 minus 1 used = 2)', async () => {
    const requester = recordingRequester();
    const h = harness({ receiptAi: true, openSignup: true, receiptAiRequester: requester });
    const p = await signedIn(h, null);
    const organization = (await h.store.organizations.getById(p.organizationId))!;
    expect(await meterAiRead(h.store, { organization, receiptId: 'seed-0', detail: 'FILL' }, h.clock.now)).toBe('counted');
    for (let i = 0; i < 10; i += 1) await toReview(h, p, NO_VENDOR, i % 5);
    await put(h, p.token, { on: true });
    expect(requester.calls[0]).toHaveLength(2);
  });

  it('without a reader wired, nothing is claimed, so the backfill runs once one is', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h);
    await toReview(h, p, NO_VENDOR, 1);
    await put(h, p.token, { on: true });
    expect(await h.store.users.receiptAiOf(p.id)).toMatchObject({ backfilledAt: null });
  });
});

describe('MUT-1253 the AI reading agreement comes before turning it on', () => {
  const refused = async (res: Response) => {
    expect(res.status).toBe(409);
    expect((await read(res)).error.code).toBe('AI_AGREEMENT_REQUIRED');
  };
  const changes = async (h: Harness, organizationId: string) => (await h.store.audit.list(organizationId, {}, { limit: 10, cursor: null })).items.filter((e) => e.action === 'user.receipt_ai_changed');

  it('409 AI_AGREEMENT_REQUIRED without an answer: nothing recorded, no audit row', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h, 'SOLO', false);
    await refused(await put(h, p.token, { on: true }));
    expect(await h.store.users.receiptAiOf(p.id)).toMatchObject({ consentAt: null, consentVersion: null });
    expect(await changes(h, p.organizationId)).toEqual([]);
    expect((await me(h, p.token)).receiptAi).toMatchObject({ on: false });
  });

  it('a "no" to the agreement is no agreement', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h, 'SOLO', false);
    expect((await answerAgreement(h, p.token, 'no')).status).toBe(200);
    await refused(await put(h, p.token, { on: true }));
  });

  it('from the review offer too, and the first opt-in backfill waits for the agreement', async () => {
    const requester = recordingRequester();
    const h = harness({ receiptAi: true, receiptAiRequester: requester });
    const p = await signedIn(h, 'SOLO', false);
    const shown = await toReview(h, p, NO_VENDOR, 0);
    const older = await toReview(h, p, NO_VENDOR, 2);
    await refused(await put(h, p.token, { on: true, readFirst: shown }));
    expect(requester.calls).toEqual([]);
    expect(await h.store.users.receiptAiOf(p.id)).toMatchObject({ backfilledAt: null });

    expect((await answerAgreement(h, p.token)).status).toBe(200);
    expect((await put(h, p.token, { on: true, readFirst: shown })).status).toBe(200);
    expect(requester.calls).toEqual([[shown, older]]);
  });

  it('turning off never needs it', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h, 'SOLO', false);
    await h.store.users.setReceiptAi(p.id, { version: RECEIPT_AI_CONSENT_VERSION }, h.clock.now, []);
    expect((await put(h, p.token, { on: false })).status).toBe(200);
    expect(await h.store.users.receiptAiOf(p.id)).toMatchObject({ consentAt: null });
  });

  it('the plan is checked first: no plan stays 403 PLAN_REQUIRED', async () => {
    const h = harness({ receiptAi: true });
    const p = await signedIn(h, null, false);
    h.clock.now = new Date(h.clock.now.getTime() + 40 * DAY);
    const token = await passwordSignIn(h, p.email, p.password);
    expect((await read(await put(h, token, { on: true }))).error.code).toBe('PLAN_REQUIRED');
  });
});
