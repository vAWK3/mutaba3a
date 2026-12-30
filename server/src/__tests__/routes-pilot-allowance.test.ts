import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read } from './helpers/accountants.js';

/** MUT-1275: a pilot grant's monthly document allowance, through the real issue route and GET /v1/billing. */

const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

async function shop(tier = 'FIRM', over: Record<string, unknown> = {}) {
  const h = issuingHarness({ store: new MemoryLedgerStore({ starterPlan: true }), invoicingForAll: true, planCheckout: true, paymentsOpen: true });
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Kitchen');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme' }, { ...on, ...idem() })));
  const expiresAt = new Date(h.now().getTime() + 30 * 86_400_000).toISOString();
  const grant = (body: Record<string, unknown>) =>
    h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier, reason: 'pilot', cohort: 'sondok-pilot', expiresAt, ...body }, ADMIN));
  const granted = await grant(over);
  expect(granted.status, await granted.clone().text()).toBe(201);
  const grantId = (await read(granted)).id as string;
  const issue = () =>
    h.app.request(
      '/v1/issued-documents',
      json({ docType: 'TAX_INVOICE', documentDate: '2026-11-05', currency: 'ILS', language: 'he', customerId: customer.id, lines: [{ description: 'Meal', kind: 'SERVICE', quantity: '1', unitPrice: '10.00' }] }, { ...on, ...idem() }),
    );
  const documents = async () => {
    const billing = await read(await h.app.request('/v1/billing', { headers: owner.auth }));
    return (billing.usage.meters as Array<{ meter: string; used: number; limit: number; level: string }>).find((m) => m.meter === 'documents')!;
  };
  const patch = (body: unknown, id = grantId) => h.app.request(`/admin/v1/billing/grants/${id}`, json(body, ADMIN, 'PATCH'));
  return { h, owner, profileId, grantId, issue, documents, patch };
}

describe('MUT-1275 pilot document allowance', () => {
  it('500 documents in a day under an allowance of 20,000: none refused, and the meter reads ok', async () => {
    const s = await shop('FIRM', { documentsPerMonth: 20_000 });
    for (let i = 0; i < 500; i++) expect((await s.issue()).status).toBe(201);
    expect(await s.documents()).toMatchObject({ used: 500, limit: 20_000, level: 'ok' });
  }, 60_000);

  it("an allowance ends with the grant: revoked, the person is back on Starter's cap of 3", async () => {
    const s = await shop('SOLO', { documentsPerMonth: 100 });
    for (let i = 0; i < 4; i++) expect((await s.issue()).status).toBe(201);
    expect(await s.documents()).toMatchObject({ used: 4, limit: 100 });
    expect((await s.h.app.request(`/admin/v1/billing/grants/${s.grantId}`, { method: 'DELETE', headers: ADMIN })).status).toBe(200);
    expect((await s.issue()).status).toBe(409);
  });

  it('a Starter-created profile under a pilot grant is never on the cap of 3', async () => {
    const s = await shop('FIRM');
    for (let i = 0; i < 4; i++) expect((await s.issue()).status).toBe(201);
    expect((await s.documents()).limit).toBeGreaterThan(3);
  });

  it('is changed and cleared by PATCH, audited with old and new; the public plans stay', async () => {
    const s = await shop('FIRM');
    const plans = await read(await s.h.app.request('/v1/plans'));
    const planCap = (await s.documents()).limit;
    expect((await read(await s.patch({ documentsPerMonth: 5_000 }))).documentsPerMonth).toBe(5_000);
    expect((await s.documents()).limit).toBe(5_000);
    expect(await read(await s.h.app.request('/v1/plans'))).toEqual(plans);
    expect((await read(await s.patch({ documentsPerMonth: null }))).documentsPerMonth).toBeNull();
    expect((await s.documents()).limit).toBe(planCap);
    const audits = (await s.h.store.audit.listByOrganization(s.profileId, 50)).filter((e) => e.action === 'billing.grant.allowance_changed');
    expect(audits.map((e) => e.metadata)).toEqual(expect.arrayContaining([expect.objectContaining({ from: null, to: 5_000 }), expect.objectContaining({ from: 5_000, to: null })]));
  });

  it('refuses an allowance without a cohort, out of range, and on a revoked grant', async () => {
    const s = await shop('FIRM');
    const plain = await s.h.app.request('/admin/v1/billing/grants', json({ userId: s.owner.userId, tier: 'FIRM', reason: 'x', documentsPerMonth: 10 }, ADMIN));
    expect(plain.status).toBe(422);
    expect((await s.patch({ documentsPerMonth: 0 })).status).toBe(422);
    expect((await s.patch({ documentsPerMonth: 1_000_001 })).status).toBe(422);
    await s.h.app.request(`/admin/v1/billing/grants/${s.grantId}`, { method: 'DELETE', headers: ADMIN });
    expect((await s.patch({ documentsPerMonth: 10 })).status).toBe(422);
  });
});
