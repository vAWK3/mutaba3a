import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { cardStatement } from '../bank-statements/__tests__/fixtures.js';
import { findingStep } from '../books/steps.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-2817 (option B): one page per month with five steps. Each thing is counted in one step only; the server says when
 * something changed since the last check; every business can close a month. The clock is 2026-11-06 09:00 UTC.
 */
class CardOcr implements OcrClient {
  async read(): Promise<OcrResult> {
    return { engine: 'pdf-text', lines: [...cardStatement().lines], pages: 2, pageTotal: 2 };
  }
}

async function setup() {
  const dispatcher = new InlineDispatcher();
  const h = accountantHarness({
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    receiptReading: { ocr: new CardOcr(), dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    reviewInbox: true,
    booksCheck: { fx: null },
  });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  return { h, owner, profileId, dispatcher };
}

async function months(h: AccountantHarness, who: Person, profileId: string, year = 2026): Promise<Loose> {
  const res = await h.app.request(`/v1/books/months?year=${year}`, { headers: who.on(profileId) });
  expect(res.status, await res.clone().text()).toBe(200);
  return read(res);
}
const monthOf = (body: Loose, month: string): Loose => body.months.find((m: Loose) => m.month === month);

async function spend(h: AccountantHarness, who: Person, profileId: string, occurredOn: string, amount = '45.00', vendor = `Vendor ${occurredOn}`): Promise<string> {
  const res = await h.app.request('/v1/expenses', json({ amount, currency: 'ILS', occurredOn, vendor }, { ...who.on(profileId), ...idem() }));
  expect(res.status, await res.clone().text()).toBe(201);
  return (await read(res)).id as string;
}

async function toReview(h: AccountantHarness, profileId: string, userId: string, date: string | null): Promise<void> {
  const suggested = date ? { readerVersion: 't', date: { value: date, source: 'ocr' as const, confidence: 0.9 } } : null;
  const r = await h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-11-06', suggested, uploadedByUserId: userId, requestId: null }, h.now());
  await h.store.expenseReceipts.complete(profileId, r.id, h.now());
}

const runCheck = async (h: AccountantHarness, who: Person, profileId: string) => expect((await h.app.request('/v1/books-check/runs', { method: 'POST', headers: who.on(profileId) })).status).toBe(201);
const closeMonth = (h: AccountantHarness, who: Person, profileId: string, month: string) => h.app.request('/v1/close', json({ month }, { ...who.on(profileId), ...idem() }));

describe('GET /v1/books/months: each month’s steps', () => {
  it('lists the months up to this one, and a missing receipt is counted in Needs receipt only', async () => {
    const { h, owner, profileId } = await setup();
    await spend(h, owner, profileId, '2026-09-10');
    await toReview(h, profileId, owner.userId, '2026-10-02');
    await toReview(h, profileId, owner.userId, null);
    await runCheck(h, owner, profileId);

    const body = await months(h, owner, profileId);
    const latest = await h.store.booksCheck.latest(profileId);
    const rules = (step: string) => latest!.findings.filter((f) => findingStep(f.rule) === step).map((f) => f.rule);
    // The expense with no receipt is Needs receipt's; what else is wrong with it (no category) is Books check's.
    expect(rules('NEEDS_RECEIPT')).toEqual(['R4']);
    expect(rules('BOOKS_CHECK')).toEqual(['R7']);
    expect(body.months.map((m: Loose) => m.month)).toEqual(Array.from({ length: 11 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`));
    expect(monthOf(body, '2026-09')).toMatchObject({ current: false, closed: false, closable: true, steps: { review: 0, statements: 0, needsReceipt: 1, booksCheck: 1, close: 'OPEN' }, left: 2 });
    expect(monthOf(body, '2026-10')).toMatchObject({ steps: { review: 1, needsReceipt: 0, booksCheck: 0 }, left: 1 });
    expect(monthOf(body, '2026-11')).toMatchObject({ current: true, closable: false, left: 0 });
    expect(body.undated).toEqual({ review: 1, statements: 0, booksCheck: 0 });
    expect(body.otherYears).toBe(0);
  });

  it('keeps statements apart from To review and names a missing one without counting it', async () => {
    const { h, owner, profileId, dispatcher } = await setup();
    const added = await h.app.request('/v1/payment-accounts', json({ kind: 'CARD', tail: '1234' }, { ...owner.on(profileId), ...idem() }));
    const account = await read(added);
    const up = await h.app.request(`/v1/bank-statements/reads?paymentAccountId=${account.id}`, { method: 'POST', headers: { ...owner.on(profileId), 'content-type': 'application/pdf' }, body: new TextEncoder().encode('%PDF-1.4\n% one\n%%EOF') });
    expect(up.status).toBe(202);
    await dispatcher.idle();

    const body = await months(h, owner, profileId);
    const counted = body.months.filter((m: Loose) => m.steps.statements > 0);
    expect(counted).toHaveLength(1);
    expect(counted[0].steps).toMatchObject({ statements: 1, review: 0 });
    const uncovered = body.months.filter((m: Loose) => m.missingStatements.length > 0);
    for (const m of uncovered) {
      expect(m.month > counted[0].month && m.month < '2026-11').toBe(true);
      expect(m.missingStatements).toEqual([{ accountId: account.id, kind: 'CARD', label: null, tail: '1234' }]);
      expect(m.left).toBe(0);
    }
  });

  it('a personal profile has no Needs receipt and no close', async () => {
    const { h, owner } = await setup();
    const body = await months(h, owner, owner.personalId);
    expect(monthOf(body, '2026-10')).toMatchObject({ closable: false, steps: { needsReceipt: null, close: null } });
  });

  it('says when something changed since the last check', async () => {
    const { h, owner, profileId } = await setup();
    // The audit log is stamped by the wall clock, so the harness's clock follows it here.
    const tick = async () => {
      await new Promise((done) => setTimeout(done, 5));
      h.setNow(new Date());
      await new Promise((done) => setTimeout(done, 5));
    };
    expect((await months(h, owner, profileId)).check).toEqual({ lastRunAt: null, changed: true });
    await spend(h, owner, profileId, '2026-10-10');
    await tick();
    await runCheck(h, owner, profileId);
    expect((await months(h, owner, profileId)).check).toMatchObject({ changed: false });
    await tick();
    await spend(h, owner, profileId, '2026-10-11');
    expect((await months(h, owner, profileId)).check.changed).toBe(true);
  });

  it('refuses a submitter and an accountant, and never reads another business', async () => {
    const { h, owner, profileId } = await setup();
    await spend(h, owner, profileId, '2026-09-10');
    const submitter = await person(h);
    await h.store.memberships.grant(submitter.userId, profileId, h.now());
    await reroleMember(h.store, submitter.userId, profileId, 'SUBMITTER');
    expect((await h.app.request('/v1/books/months?year=2026', { headers: submitter.on(profileId) })).status).toBe(403);
    const accountant = await shared(h, owner, profileId);
    expect((await h.app.request('/v1/books/months?year=2026', { headers: accountant.on(profileId) })).status).toBe(403);
    const stranger = await person(h);
    expect((await h.app.request('/v1/books/months?year=2026', { headers: stranger.on(profileId) })).status).toBeGreaterThanOrEqual(403);
    const theirs = await businessOf(h, stranger, 'Other');
    expect(monthOf(await months(h, stranger, theirs), '2026-09').left).toBe(0);
  });
});

describe('MUT-2817 every business can close a month', () => {
  it('one person alone, with no team and no accountant: the first close takes the earlier months too and the month then refuses changes', async () => {
    const { h, owner, profileId } = await setup();
    await spend(h, owner, profileId, '2026-09-10');
    expect((await closeMonth(h, owner, profileId, '2026-10')).status).toBe(200);
    const body = await months(h, owner, profileId);
    expect(body.closedThrough).toBe('2026-10');
    expect(monthOf(body, '2026-09')).toMatchObject({ closed: true, closable: false, steps: { close: 'CLOSED', needsReceipt: 1 } });
    const refused = await h.app.request('/v1/expenses', json({ amount: '5.00', currency: 'ILS', occurredOn: '2026-09-11' }, { ...owner.on(profileId), ...idem() }));
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.code).toBe('PERIOD_CLOSED');
  });

  it('a personal profile has no close', async () => {
    const { h, owner } = await setup();
    const res = await closeMonth(h, owner, owner.personalId, '2026-10');
    expect(res.status).toBe(409);
  });
});

describe('GET /v1/waiting?books=1: the same numbers, statements on their own', () => {
  it('leaves a missing receipt out of Books check, and old phones get what they did', async () => {
    const { h, owner, profileId, dispatcher } = await setup();
    await spend(h, owner, profileId, '2026-10-10');
    const up = await h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...owner.on(profileId), 'content-type': 'application/pdf' }, body: new TextEncoder().encode('%PDF-1.4\n% two\n%%EOF') });
    expect(up.status).toBe(202);
    await dispatcher.idle();
    await runCheck(h, owner, profileId);

    const groups = async (query: string) => {
      const body = await read(await h.app.request(`/v1/waiting${query}`, { headers: owner.on(profileId) }));
      return Object.fromEntries(body.groups.map((g: Loose) => [g.source, g.count]));
    };
    const old = await groups('');
    // Phones in use: the statement inside To review, and Books check with the missing receipt (R4) and the missing category (R7).
    expect(old).toMatchObject({ review: 1, needs_receipt: 1, books_check: 2 });
    expect(old.statements).toBeUndefined();
    const fresh = await groups('?books=1');
    expect(fresh).toMatchObject({ statements: 1, needs_receipt: 1, books_check: 1 });
    expect(fresh.review).toBeUndefined();
  });
});
