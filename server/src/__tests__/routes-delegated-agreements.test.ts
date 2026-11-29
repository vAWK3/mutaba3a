import { describe, expect, it } from 'vitest';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { json, read } from './helpers/oauth-agent.js';

/**
 * MUT-718 follow-up: agreements and retainers through the person token. Malafat writes them as the person; only a
 * Partner may (ADR-369), and a portal or phone session still never does (agreements stay Malafat-only for them).
 */

let n = 0;
const idem = () => ({ 'idempotency-key': `key-${++n}-${Math.random().toString(36).slice(2, 10)}` });

async function firmWithProject(role: 'PARTNER' | 'BOOKKEEPER') {
  const h = await delegatedHarness();
  const firm = await malafatFirm(h);
  const p = await lawyer(h, firm, role);
  const conn = await connectDelegated(h, p, firm);
  const key = { authorization: `Bearer ${firm.orgKey}` };
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Haddad', externalReference: { provider: 'MALAFAT', externalId: `c-${++n}` } }, { ...key, ...idem() })));
  const project = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Case', currency: 'ILS', externalReference: { provider: 'MALAFAT', externalId: `m-${++n}` } }, { ...key, ...idem() })));
  await h.app.request('/v1/settings/vat', json({ rateBasisPoints: 1800, effectiveFrom: '2025-01-01' }, key, 'PUT'));
  const today = h.now().toISOString().slice(0, 10);
  const agreement = { projectId: project.id, amount: '1000.00', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', agreementDate: today, paymentTerms: 'EOM', installments: [{ label: 'I1', amount: '1000.00', trigger: { type: 'MANUAL' } }] };
  const retainer = { projectId: project.id, monthlyAmount: '200.00', pricingBasis: 'VAT_EXCLUSIVE', startMonth: today.slice(0, 7), billingDay: 1, paymentTerms: 'EOM' };
  return { h, firm, p, conn, key, project, agreement, retainer };
}
type Ctx = Awaited<ReturnType<typeof firmWithProject>>;
const as = (ctx: Ctx, extra: Record<string, string> = {}) => ({ ...ctx.conn.headers(), ...extra });

async function createAgreement(ctx: Ctx) {
  const pre = await ctx.h.app.request('/v1/agreements/preview', json(ctx.agreement, as(ctx)));
  if (pre.status !== 200) return { pre, res: pre };
  const token = (await read(pre)).previewToken;
  const res = await ctx.h.app.request('/v1/agreements', json({ ...ctx.agreement, previewToken: token }, as(ctx, idem())));
  return { pre, res };
}

describe('agreements and retainers through the person token (MUT-718)', () => {
  it('a Partner previews, creates and cancels an agreement as themself; the audit says so', async () => {
    const ctx = await firmWithProject('PARTNER');
    const { pre, res } = await createAgreement(ctx);
    expect(pre.status).toBe(200);
    expect(res.status).toBe(201);
    const created = await read(res);
    const rows = (await ctx.h.store.audit.listByOrganization(ctx.firm.organizationId, 100)).filter((e) => e.action === 'agreement.created');
    expect(rows[0]).toMatchObject({ actorType: 'USER', actorId: ctx.p.userId, metadata: expect.objectContaining({ via: 'malafat' }) });
    const cancel = await ctx.h.app.request(`/v1/agreements/${created.agreement.id}/cancel`, json({}, as(ctx, idem())));
    expect(cancel.status).toBe(200);
    const cancelled = (await ctx.h.store.audit.listByOrganization(ctx.firm.organizationId, 100)).filter((e) => e.action === 'agreement.cancelled');
    expect(cancelled[0]).toMatchObject({ actorType: 'USER', actorId: ctx.p.userId });
  });

  it('a Partner creates and cancels a retainer as themself', async () => {
    const ctx = await firmWithProject('PARTNER');
    const pre = await ctx.h.app.request('/v1/retainers/preview', json(ctx.retainer, as(ctx)));
    expect(pre.status, JSON.stringify(await pre.clone().json())).toBe(200);
    const res = await ctx.h.app.request('/v1/retainers', json({ ...ctx.retainer, previewToken: (await read(pre)).previewToken }, as(ctx, idem())));
    expect(res.status).toBe(201);
    const id = (await read(res)).agreement.id as string;
    const cancel = await ctx.h.app.request(`/v1/retainers/${id}/cancel`, json({ effectiveDate: ctx.retainer.startMonth + '-28', finalMonth: 'FULL' }, as(ctx, idem())));
    expect(cancel.status, JSON.stringify(await cancel.clone().json())).toBe(200);
    const rows = (await ctx.h.store.audit.listByOrganization(ctx.firm.organizationId, 100)).filter((e) => e.action === 'retainer.cancelled');
    expect(rows[0]).toMatchObject({ actorType: 'USER', actorId: ctx.p.userId });
  });

  it('a Bookkeeper may preview but not create, and nothing is written', async () => {
    const ctx = await firmWithProject('BOOKKEEPER');
    const { pre, res } = await createAgreement(ctx);
    expect(pre.status).toBe(200);
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'READ_ONLY_PROFILE', details: { domain: 'agreements' } });
    const list = await read(await ctx.h.app.request('/v1/agreements', { headers: ctx.key }));
    expect(list.items).toHaveLength(0);
  });

  it('a Partner’s own portal session still can’t write an agreement', async () => {
    const ctx = await firmWithProject('PARTNER');
    const res = await ctx.h.app.request('/v1/agreements/preview', json(ctx.agreement, { ...ctx.p.cookie, 'x-mutaba3a-profile': ctx.firm.organizationId }));
    expect(res.status).toBe(403);
  });

  it('the firm-wide key still creates exactly as before', async () => {
    const ctx = await firmWithProject('PARTNER');
    const pre = await read(await ctx.h.app.request('/v1/agreements/preview', json(ctx.agreement, ctx.key)));
    const res = await ctx.h.app.request('/v1/agreements', json({ ...ctx.agreement, previewToken: pre.previewToken }, { ...ctx.key, ...idem() }));
    expect(res.status).toBe(201);
    const rows = (await ctx.h.store.audit.listByOrganization(ctx.firm.organizationId, 100)).filter((e) => e.action === 'agreement.created');
    expect(rows[0]).toMatchObject({ actorType: 'API_KEY' });
  });
});
