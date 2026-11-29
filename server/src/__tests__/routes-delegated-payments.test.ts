import { describe, expect, it } from 'vitest';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { json, read } from './helpers/oauth-agent.js';

/**
 * MUT-718 follow-up: payments and allocations through the person token. Malafat records, previews, allocates and
 * corrects a payment as the person, on the role table (Partner and Bookkeeper receive money; a Submitter does not).
 */

let n = 0;
const idem = () => ({ 'idempotency-key': `key-${++n}-${Math.random().toString(36).slice(2, 10)}` });

async function firmWithCharge(role: 'PARTNER' | 'BOOKKEEPER' | 'OFFICE_ADMIN') {
  const h = await delegatedHarness();
  const firm = await malafatFirm(h);
  const p = await lawyer(h, firm, role);
  const conn = await connectDelegated(h, p, firm);
  const key = { authorization: `Bearer ${firm.orgKey}` };
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Haddad', externalReference: { provider: 'MALAFAT', externalId: `c-${++n}` } }, { ...key, ...idem() })));
  const project = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Case', currency: 'ILS', externalReference: { provider: 'MALAFAT', externalId: `m-${++n}` } }, { ...key, ...idem() })));
  const today = h.now().toISOString().slice(0, 10);
  const body = { projectId: project.id, amount: '1000.00', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', agreementDate: today, paymentTerms: 'EOM', installments: [{ label: 'I1', amount: '1000.00', trigger: { type: 'IMMEDIATE' } }] };
  const preview = await read(await h.app.request('/v1/agreements/preview', json(body, key)));
  const created = await read(await h.app.request('/v1/agreements', json({ ...body, previewToken: preview.previewToken }, { ...key, ...idem() })));
  const list = await read(await h.app.request(`/v1/receivables?projectId=${project.id}`, { headers: key }));
  const receivable = (list.items as Array<{ id: string; agreementId: string }>).find((r) => r.agreementId === created.agreement.id)!;
  return { h, firm, p, conn, key, customer, receivable, today };
}
type Ctx = Awaited<ReturnType<typeof firmWithCharge>>;

const as = (ctx: Ctx, extra: Record<string, string> = {}) => ({ ...ctx.conn.headers(), ...extra });

async function previewOf(ctx: Ctx, amount: string, allocations: Array<{ receivableId: string; amount: string }>) {
  const res = await ctx.h.app.request('/v1/allocations/preview', json({ customerId: ctx.customer.id, currency: 'ILS', amount, allocations }, as(ctx)));
  return { res, body: await read(res) };
}

async function payAsPerson(ctx: Ctx, amount: string, allocations: Array<{ receivableId: string; amount: string }>) {
  const { body } = await previewOf(ctx, amount, allocations);
  return ctx.h.app.request('/v1/payments', json({ customerId: ctx.customer.id, currency: 'ILS', amount, receivedOn: ctx.today, method: 'BANK', allocations, previewToken: body.previewToken }, as(ctx, idem())));
}

describe('payments through the person token (MUT-718)', () => {
  it('a Partner previews and records a payment as themself; the audit and the payment name them', async () => {
    const ctx = await firmWithCharge('PARTNER');
    const alloc = [{ receivableId: ctx.receivable.id, amount: '400.00' }];
    expect((await previewOf(ctx, '400.00', alloc)).res.status).toBe(200);
    const res = await payAsPerson(ctx, '400.00', alloc);
    expect(res.status).toBe(201);
    const payment = await read(res);
    expect(payment).toMatchObject({ origin: 'integration', capturedBy: { userId: ctx.p.userId } });
    const rows = (await ctx.h.store.audit.listByOrganization(ctx.firm.organizationId, 100)).filter((e) => e.entityId === payment.id && e.action === 'payment.recorded');
    expect(rows[0]).toMatchObject({ actorType: 'USER', actorId: ctx.p.userId, metadata: expect.objectContaining({ via: 'malafat' }) });
  });

  it('a Bookkeeper allocates the unallocated rest of a payment later, as themself', async () => {
    const ctx = await firmWithCharge('BOOKKEEPER');
    const unallocated = await read(await payAsPerson(ctx, '300.00', []));
    const alloc = [{ receivableId: ctx.receivable.id, amount: '300.00' }];
    const pre = await read(await ctx.h.app.request('/v1/allocations/preview', json({ paymentId: unallocated.id, allocations: alloc }, as(ctx))));
    const res = await ctx.h.app.request(`/v1/payments/${unallocated.id}/allocations`, json({ allocations: alloc, previewToken: pre.previewToken }, as(ctx, idem())));
    expect(res.status).toBe(200);
    const rows = (await ctx.h.store.audit.listByOrganization(ctx.firm.organizationId, 100)).filter((e) => e.action === 'payment.allocated');
    expect(rows[0]).toMatchObject({ actorType: 'USER', actorId: ctx.p.userId });
  });

  it('an office admin (Submitter) is refused with their role, and nothing is written', async () => {
    const ctx = await firmWithCharge('OFFICE_ADMIN');
    const res = await ctx.h.app.request('/v1/payments', json({ customerId: ctx.customer.id, currency: 'ILS', amount: '100.00', receivedOn: ctx.today, method: 'BANK', allocations: [], previewToken: 'x'.repeat(20) }, as(ctx, idem())));
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { role: 'SUBMITTER' } });
    expect((await ctx.h.store.payments.list(ctx.firm.organizationId, {}, { limit: 10, cursor: null })).items).toHaveLength(0);
  });

  it('a Partner corrects a payment through the token', async () => {
    const ctx = await firmWithCharge('PARTNER');
    const alloc = [{ receivableId: ctx.receivable.id, amount: '400.00' }];
    const original = await read(await payAsPerson(ctx, '400.00', alloc));
    const body = { amount: '500.00', receivedOn: ctx.today, method: 'BANK', allocations: [{ receivableId: ctx.receivable.id, amount: '500.00' }] };
    const pre = await ctx.h.app.request(`/v1/payments/${original.id}/correct/preview`, json(body, as(ctx)));
    expect(pre.status).toBe(200);
    const token = (await read(pre)).previewToken;
    const res = await ctx.h.app.request(`/v1/payments/${original.id}/correct`, json({ ...body, previewToken: token, reasonCode: 'ENTERED_BY_MISTAKE' }, as(ctx, idem())));
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    expect((await read(res)).payment).toMatchObject({ amount: expect.stringContaining('500') });
  });

  it('the firm-wide key still records exactly as before, with no person on the payment', async () => {
    const ctx = await firmWithCharge('PARTNER');
    const alloc = [{ receivableId: ctx.receivable.id, amount: '200.00' }];
    const pre = await read(await ctx.h.app.request('/v1/allocations/preview', json({ customerId: ctx.customer.id, currency: 'ILS', amount: '200.00', allocations: alloc }, ctx.key)));
    const res = await ctx.h.app.request('/v1/payments', json({ customerId: ctx.customer.id, currency: 'ILS', amount: '200.00', receivedOn: ctx.today, method: 'BANK', allocations: alloc, previewToken: pre.previewToken }, { ...ctx.key, ...idem() }));
    expect(res.status).toBe(201);
    expect((await read(res)).capturedBy).toBeNull();
  });
});

describe('an invoiced payment stays closed through the token (MUT-712 rule)', () => {
  it('correcting a payment with an issued receipt is 409 HAS_DOCUMENT', async () => {
    const ctx = await firmWithCharge('PARTNER');
    const original = await read(await payAsPerson(ctx, '400.00', [{ receivableId: ctx.receivable.id, amount: '400.00' }]));
    const id = `doc-${++n}`;
    (ctx.h.store as unknown as { issuedDocMap: Map<string, unknown> }).issuedDocMap.set(id, { id, organizationId: ctx.firm.organizationId, docType: 'RECEIPT', number: 1, issuedAt: ctx.h.now(), paymentId: original.id, receivableId: null });
    const body = { amount: '500.00', receivedOn: ctx.today, method: 'BANK', allocations: [{ receivableId: ctx.receivable.id, amount: '500.00' }] };
    const pre = await ctx.h.app.request(`/v1/payments/${original.id}/correct/preview`, json(body, as(ctx)));
    expect(pre.status).toBe(409);
    expect((await read(pre)).error.details).toMatchObject({ reason: 'HAS_DOCUMENT' });
  });
});
