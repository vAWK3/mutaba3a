import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { PLAN_LIMITS } from '../billing/plans.js';
import { createLogger } from '../logger.js';
import { planLimitActions } from '../operator/actions/planLimits.js';
import { TOKEN_ACTOR } from '../operator/actor.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-950 (epic MUT-949): plan limits as data. The public plans list, an operator change taking effect (now for an
 * increase, next month for a decrease), Starter's 409 at the new numbers, and the person's notice shown once.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

function harness() {
  return issuingHarness({
    store: new MemoryLedgerStore({ starterPlan: true }),
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    invoicingForAll: true,
    planCheckout: true,
    paymentsOpen: true,
  });
}

const operator = (h: AccountantHarness) => planLimitActions({ store: h.store as MemoryLedgerStore, logger: createLogger('silent') });
const ctx = (h: AccountantHarness) => ({ actor: TOKEN_ACTOR, at: h.now(), requestId: 'req-test', requestUrl: 'http://localhost/admin' });

async function starterBusiness(h: AccountantHarness) {
  const who = await person(h);
  const profileId = await businessOf(h, who, 'Barmajiyat');
  const on = who.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme Digital Ltd.' }, { ...on, ...idem() })));
  return { who, on, customerId: customer.id as string };
}

const invoice = (customerId: string) => ({
  docType: 'TAX_INVOICE',
  documentDate: '2026-11-06',
  currency: 'ILS',
  language: 'he',
  customerId,
  lines: [{ description: 'Sprint 3', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }],
});

describe('GET /v1/plans', () => {
  it('is public and equals today’s numbers when nothing is stored (AC1)', async () => {
    const h = harness();
    const res = await h.app.request('/v1/plans');
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.plans.map((p: { plan: string }) => p.plan)).toEqual(['starter', 'solo', 'business', 'firm']);
    for (const p of body.plans) {
      expect(p.limits).toEqual(PLAN_LIMITS[p.plan as keyof typeof PLAN_LIMITS]);
      expect(p.scheduled).toEqual([]);
    }
  });

  it('is cacheable for a minute, with an ETag that answers 304 (AC7)', async () => {
    const h = harness();
    const first = await h.app.request('/v1/plans');
    expect(first.headers.get('cache-control')).toBe('public, max-age=60');
    const etag = first.headers.get('etag')!;
    expect(etag).toMatch(/^"[0-9a-f]{24}"$/);
    const again = await h.app.request('/v1/plans', { headers: { 'if-none-match': etag } });
    expect(again.status).toBe(304);
    await operator(h).apply(ctx(h), { solo: { documentsPerMonth: 80 } });
    const changed = await h.app.request('/v1/plans', { headers: { 'if-none-match': etag } });
    expect(changed.status).toBe(200);
    expect(changed.headers.get('etag')).not.toBe(etag);
  });

  it('shows an increase at once, and a decrease as scheduled with its date, leaving today’s number (AC2, AC3)', async () => {
    const h = harness();
    await operator(h).apply(ctx(h), { solo: { documentsPerMonth: 80 }, business: { scansPerMonth: 400 } });
    const body = await read(await h.app.request('/v1/plans'));
    const solo = body.plans.find((p: { plan: string }) => p.plan === 'solo');
    const business = body.plans.find((p: { plan: string }) => p.plan === 'business');
    expect(solo.limits.documentsPerMonth).toBe(80);
    expect(business.limits.scansPerMonth).toBe(500);
    expect(business.scheduled).toEqual([{ field: 'scansPerMonth', value: 400, effectiveFrom: '2026-11-30T22:00:00.000Z' }]);
    h.setNow(new Date('2026-11-30T22:00:00Z'));
    const after = await read(await h.app.request('/v1/plans'));
    expect(after.plans.find((p: { plan: string }) => p.plan === 'business')).toMatchObject({ limits: { scansPerMonth: 400 }, scheduled: [] });
  });
});

describe('the operator action', () => {
  it('refuses an invalid table with every problem named, and writes nothing (AC5)', async () => {
    const h = harness();
    await expect(operator(h).apply(ctx(h), { starter: { partners: 1 }, solo: { documentsPerMonth: 999 } })).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: { problems: expect.arrayContaining([{ plan: 'starter', field: 'partners', reason: 'starter-partners' }, { plan: 'business', field: 'documentsPerMonth', reason: 'order' }]) },
    });
    expect(await (h.store as MemoryLedgerStore).planLimits.rows()).toEqual([]);
  });

  it('records who changed what and when; the history keeps a replaced decrease', async () => {
    const h = harness();
    const actions = operator(h);
    await actions.apply(ctx(h), { business: { scansPerMonth: 400 } });
    await actions.apply(ctx(h), { business: { scansPerMonth: 450 } });
    const { history, scheduled } = await actions.view(h.now());
    expect(history.map((r) => [r.plan, r.field, r.previousValue, r.value, r.createdBy, r.cancelledAt !== null])).toEqual([
      ['business', 'scansPerMonth', 500, 400, 'admin', true],
      ['business', 'scansPerMonth', 500, 450, 'admin', false],
    ]);
    expect(scheduled).toHaveLength(1);
  });
});

describe('/admin/v1/plan-limits', () => {
  const put = (h: AccountantHarness, limits: unknown, headers: Record<string, string> = ADMIN) => h.app.request('/admin/v1/plan-limits', json({ limits }, headers, 'PUT'));

  it('needs the admin token', async () => {
    const h = harness();
    expect((await h.app.request('/admin/v1/plan-limits')).status).toBe(401);
    expect((await put(h, { solo: { documentsPerMonth: 80 } }, {})).status).toBe(401);
  });

  it('changes the named limits, answers with what was written and the history, and shows on /v1/plans', async () => {
    const h = harness();
    const res = await put(h, { solo: { documentsPerMonth: 80 }, business: { scansPerMonth: 400 } });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.changed.map((r: { plan: string; field: string; value: number; createdBy: string }) => [r.plan, r.field, r.value, r.createdBy])).toEqual(
      expect.arrayContaining([['solo', 'documentsPerMonth', 80, 'admin'], ['business', 'scansPerMonth', 400, 'admin']]),
    );
    expect(body.limits.solo.documentsPerMonth).toBe(80);
    expect(body.scheduled).toEqual([{ plan: 'business', field: 'scansPerMonth', value: 400, effectiveFrom: '2026-11-30T22:00:00.000Z' }]);
    const view = await read(await h.app.request('/admin/v1/plan-limits', { headers: ADMIN }));
    expect(view.history).toHaveLength(2);
    const plans = await read(await h.app.request('/v1/plans'));
    expect(plans.plans.find((p: { plan: string }) => p.plan === 'solo').limits.documentsPerMonth).toBe(80);
  });

  it('answers 422 with every problem, and an unknown plan or field is refused', async () => {
    const h = harness();
    const bad = await put(h, { starter: { partners: 1 }, solo: { documentsPerMonth: 999 } });
    expect(bad.status).toBe(422);
    expect((await read(bad)).error.details.problems).toEqual(expect.arrayContaining([{ plan: 'starter', field: 'partners', reason: 'starter-partners' }]));
    expect((await put(h, { solo: { seats: 3 } })).status).toBe(422);
    expect((await put(h, { enterprise: { businesses: 3 } })).status).toBe(422);
    expect((await put(h, { solo: { documentsPerMonth: -1 } })).status).toBe(422);
  });

  it('an announced decrease survives an unrelated change, and naming the value in force cancels it', async () => {
    const h = harness();
    await put(h, { business: { scansPerMonth: 400 } });
    await put(h, { solo: { documentsPerMonth: 60 } });
    expect((await read(await h.app.request('/admin/v1/plan-limits', { headers: ADMIN }))).scheduled).toHaveLength(1);
    const cancelled = await read(await put(h, { business: { scansPerMonth: 500 } }));
    expect(cancelled.cancelled).toBe(1);
    expect(cancelled.scheduled).toEqual([]);
    expect(cancelled.limits.business.scansPerMonth).toBe(500);
  });
});

describe('Starter at the new numbers (AC6)', () => {
  it('refuses with 409 PLAN_LIMIT at a raised number, not before', async () => {
    const h = harness();
    const w = await starterBusiness(h);
    await operator(h).apply(ctx(h), { starter: { documentsPerMonth: 5 }, solo: { documentsPerMonth: 50 } });
    for (let i = 0; i < 5; i++) expect((await h.app.request('/v1/issued-documents', json(invoice(w.customerId), { ...w.on, ...idem() }))).status).toBe(201);
    const refused = await h.app.request('/v1/issued-documents', json(invoice(w.customerId), { ...w.on, ...idem() }));
    expect(refused.status).toBe(409);
    expect((await read(refused)).error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'documents', plan: 'starter', used: 5, cap: 5 } });
  });

  it('a decrease leaves this month alone and refuses from the next (AC3)', async () => {
    const h = harness();
    const w = await starterBusiness(h);
    await operator(h).apply(ctx(h), { starter: { documentsPerMonth: 2 } });
    for (let i = 0; i < 3; i++) expect((await h.app.request('/v1/issued-documents', json(invoice(w.customerId), { ...w.on, ...idem() }))).status).toBe(201);
    expect((await h.app.request('/v1/issued-documents', json(invoice(w.customerId), { ...w.on, ...idem() }))).status).toBe(409);
    h.setNow(new Date('2026-11-30T22:30:00Z'));
    for (let i = 0; i < 2; i++) expect((await h.app.request('/v1/issued-documents', json(invoice(w.customerId), { ...w.on, ...idem() }))).status).toBe(201);
    const refused = await h.app.request('/v1/issued-documents', json(invoice(w.customerId), { ...w.on, ...idem() }));
    expect((await read(refused)).error.details).toMatchObject({ limit: 'documents', used: 2, cap: 2 });
  });
});

describe('the notice shows once', () => {
  it('lists an increase for the person’s plan, then nothing after they have seen it', async () => {
    const h = harness();
    const who = await person(h);
    await businessOf(h, who, 'Barmajiyat');
    expect((await read(await h.app.request('/v1/billing', { headers: who.auth }))).planNotices).toEqual([]);
    h.setNow(new Date('2026-11-07T09:00:00Z'));
    await operator(h).apply(ctx(h), { starter: { documentsPerMonth: 5 } });
    h.setNow(new Date('2026-11-08T09:00:00Z'));
    const first = (await read(await h.app.request('/v1/billing', { headers: who.auth }))).planNotices;
    expect(first).toEqual([{ field: 'documentsPerMonth', from: 3, to: 5, direction: 'increase', effectiveFrom: '2026-11-07T09:00:00.000Z', announcedAt: '2026-11-07T09:00:00.000Z' }]);
    const seen = await h.app.request('/v1/billing/plan-limits-seen', json({ through: first[0].announcedAt }, who.auth));
    expect(seen.status).toBe(200);
    expect((await read(await h.app.request('/v1/billing', { headers: who.auth }))).planNotices).toEqual([]);
  });

  it('never moves the cursor back or past now', async () => {
    const h = harness();
    const who = await person(h);
    await h.app.request('/v1/billing/plan-limits-seen', json({ through: '2026-11-07T00:00:00.000Z' }, who.auth));
    const later = await read(await h.app.request('/v1/billing/plan-limits-seen', json({ through: '2027-01-01T00:00:00.000Z' }, who.auth)));
    expect(later.seenAt).toBe(h.now().toISOString());
    const earlier = await read(await h.app.request('/v1/billing/plan-limits-seen', json({ through: '2026-11-01T00:00:00.000Z' }, who.auth)));
    expect(earlier.seenAt).toBe(h.now().toISOString());
  });

  it('refuses a signed-out caller', async () => {
    const h = harness();
    expect((await h.app.request('/v1/billing/plan-limits-seen', json({ through: '2026-11-07T00:00:00.000Z' }))).status).toBe(401);
  });
});
