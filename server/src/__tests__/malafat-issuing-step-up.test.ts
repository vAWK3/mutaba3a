import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import type { MalafatRole } from '../repositories/ports.js';
import { verifyMalafatStepUp, publicStepUpJwk } from '../auth/malafat-step-up.js';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm, signingKey, type DelegatedHarness, type MalafatFirm } from './helpers/delegated.js';
import { json, read } from './helpers/oauth-agent.js';
import { setUpFromMalafat } from './helpers/malafat-issuing.js';

/**
 * MUT-1738 (epic MUT-713, ADR-513 d3): Malafat issues as the person. Every delegated call that changes issuing carries
 * X-Malafat-Step-Up, an ES256 assertion signed with the key Malafat registered, fresh and single-use.
 */

let n = 0;
const idem = () => ({ 'idempotency-key': `key-${++n}-${Math.random().toString(36).slice(2, 10)}` });
const ISSUER = { legalName: 'Sader Law Office', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };
type Key = Awaited<ReturnType<typeof signingKey>>;

async function setup(options: { role?: MalafatRole; on?: boolean } = {}) {
  const h = await delegatedHarness({ app: { malafatFirmIssuing: options.on ?? true, invoicingForAll: true } });
  const firm = await malafatFirm(h);
  const partner = await lawyer(h, firm, 'PARTNER');
  const person = options.role && options.role !== 'PARTNER' ? await lawyer(h, firm, options.role) : partner;
  const orgKey = { authorization: `Bearer ${firm.orgKey}` };
  // The Partner sets the firm up from Malafat (MUT-726); the brand pack brings the address (MUT-1740).
  const ready = await setUpFromMalafat(h, firm, partner);
  const key = ready.key;
  const conn = person === partner ? ready.conn : await connectDelegated(h, person, firm);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Haddad', externalReference: { provider: 'MALAFAT', externalId: `c-${++n}` } }, { ...orgKey, ...idem() })));
  const project = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Haddad v. State', currency: 'ILS', externalReference: { provider: 'MALAFAT', externalId: `m-${++n}` } }, { ...orgKey, ...idem() })));
  return { h, firm, person, conn, key, orgKey, customer, project, today: h.now().toISOString().slice(0, 10) };
}
type Ctx = Awaited<ReturnType<typeof setup>>;

const register = (h: DelegatedHarness, firm: MalafatFirm, key: Key, jwk: Record<string, unknown> = key.jwk as Record<string, unknown>) =>
  h.app.request('/v1/integration/step-up-key', json({ jwk }, { authorization: `Bearer ${firm.orgKey}` }, 'PUT'));

async function assertion(ctx: Ctx, over: Record<string, unknown> = {}, opts: { key?: Key; kid?: string; lifetime?: number; authAgo?: number } = {}) {
  const now = Math.floor(ctx.h.now().getTime() / 1000);
  const claims = { iss: ctx.h.clientId, aud: 'mtb3a-issuing', sub: ctx.person.userId, tid: ctx.firm.tenant, amr: ['otp'], auth_time: now - (opts.authAgo ?? 60), iat: now, exp: now + (opts.lifetime ?? 120), jti: randomUUID(), ...over };
  return new SignJWT(claims).setProtectedHeader({ alg: 'ES256', kid: opts.kid ?? (opts.key ?? ctx.key).jwk.kid! }).sign((opts.key ?? ctx.key).privateKey);
}

const invoice = (ctx: Ctx, amount = '250.00') => ({ docType: 'TAX_INVOICE', documentDate: ctx.today, currency: 'ILS', language: 'ar', customerId: ctx.customer.id, projectId: ctx.project.id, pricesIncludeVat: true, lines: [{ description: 'Consultation', kind: 'SERVICE', quantity: '1', unitPrice: amount, pricesIncludeVat: true }] });
const issueAs = (ctx: Ctx, body: unknown, stepUp: string | null) => ctx.h.app.request('/v1/issued-documents', json(body, { ...ctx.conn.headers(), ...idem(), ...(stepUp ? { 'x-malafat-step-up': stepUp } : {}) }));

async function refusedWith(res: Response, reason: string) {
  expect(res.status).toBe(403);
  expect(await read(res)).toMatchObject({ error: { details: { reason } } });
}

describe('PUT /v1/integration/step-up-key (MUT-1738 AC1)', () => {
  it('stores a public P-256 key; a private key or another curve is 422; a kid naming another key is 409', async () => {
    const ctx = await setup();
    expect(await read(await register(ctx.h, ctx.firm, ctx.key))).toMatchObject({ kid: 'step-1', created: false });
    expect((await register(ctx.h, ctx.firm, ctx.key, { ...ctx.key.jwk, d: 'x'.repeat(43) })).status).toBe(422);
    expect((await register(ctx.h, ctx.firm, ctx.key, { ...ctx.key.jwk, crv: 'P-384' })).status).toBe(422);
    const other = await signingKey('step-1');
    const taken = await register(ctx.h, ctx.firm, other);
    expect(taken.status).toBe(409);
    expect(await read(taken)).toMatchObject({ error: { details: { reason: 'KID_TAKEN' } } });
    const rows = (await ctx.h.store.audit.listByOrganization(ctx.firm.organizationId, 100)).filter((e) => e.action === 'integration.step_up_key_registered');
    expect(rows).toHaveLength(1);
  });

  it('a session cannot register a key', async () => {
    const ctx = await setup();
    const res = await ctx.h.app.request('/v1/integration/step-up-key', json({ jwk: ctx.key.jwk }, { ...ctx.person.cookie, 'x-mutaba3a-profile': ctx.firm.organizationId }, 'PUT'));
    expect([401, 403]).toContain(res.status);
  });
});

describe('delegated issuing with a step-up (MUT-1738)', () => {
  it('a delegated Partner issues a tax invoice, a receipt and a credit note; audit carries via and amr; the event says malafat (AC2, AC5, AC6)', async () => {
    const ctx = await setup();
    const res = await issueAs(ctx, invoice(ctx), await assertion(ctx));
    expect(res.status, await res.clone().text()).toBe(201);
    const doc = await read(res);
    expect(doc).toMatchObject({ docType: 'TAX_INVOICE', projectId: ctx.project.id });
    const receipt = await issueAs(ctx, { docType: 'RECEIPT', documentDate: ctx.today, currency: 'ILS', language: 'ar', customerId: ctx.customer.id, appliesToDocumentId: doc.id, payment: { method: 'BANK', reference: null, receivedOn: ctx.today }, lines: [{ description: 'Payment', kind: 'SERVICE', quantity: '1', unitPrice: '100.00' }] }, await assertion(ctx));
    expect(receipt.status, await receipt.clone().text()).toBe(201);
    const credit = await issueAs(ctx, { docType: 'CREDIT_NOTE', documentDate: ctx.today, currency: 'ILS', language: 'ar', customerId: ctx.customer.id, originalId: doc.id, pricesIncludeVat: true, lines: [{ description: 'Credit', kind: 'SERVICE', quantity: '1', unitPrice: '150.00', pricesIncludeVat: true }] }, await assertion(ctx));
    expect(credit.status, await credit.clone().text()).toBe(201);
    const rows = (await ctx.h.store.audit.listByOrganization(ctx.firm.organizationId, 200)).filter((e) => e.action === 'issued_document.issued');
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row).toMatchObject({ actorType: 'USER', actorId: ctx.person.userId, metadata: expect.objectContaining({ via: 'malafat', stepUp: { amr: ['otp'] } }) });
  });

  it('a delegated Bookkeeper issues too (AC5)', async () => {
    const ctx = await setup({ role: 'BOOKKEEPER' });
    const res = await issueAs(ctx, invoice(ctx), await assertion(ctx));
    expect(res.status, await res.clone().text()).toBe(201);
  });

  it('a delegated Submitter is 403 ROLE (AC5)', async () => {
    const ctx = await setup({ role: 'OFFICE_ADMIN' });
    await refusedWith(await issueAs(ctx, invoice(ctx), await assertion(ctx)), 'ROLE');
  });

  it('delegated reads need no assertion', async () => {
    const ctx = await setup();
    expect((await ctx.h.app.request('/v1/issued-documents', { headers: ctx.conn.headers() })).status).toBe(200);
  });

  it('the draft PDF is a preview and needs no assertion; producing a document\'s PDF still does (MUT-2732)', async () => {
    const ctx = await setup();
    // `{documentId}/pdf` also matches this path, with documentId "preview": the gate judges the route that answers.
    const draft = await ctx.h.app.request('/v1/issued-documents/preview/pdf', json(invoice(ctx), ctx.conn.headers()));
    expect(draft.status, await draft.clone().text()).toBe(200);
    expect(draft.headers.get('content-type')).toBe('application/pdf');
    await refusedWith(await ctx.h.app.request(`/v1/issued-documents/${randomUUID()}/pdf`, json({}, { ...ctx.conn.headers(), ...idem() })), 'TWO_STEP_REQUIRED');
  });

  it('with the switch off, a delegated call is 404 (AC2)', async () => {
    const h = await delegatedHarness({ app: { malafatFirmIssuing: false, invoicingForAll: true } });
    const firm = await malafatFirm(h);
    const p = await lawyer(h, firm, 'PARTNER');
    const conn = await connectDelegated(h, p, firm);
    const off = await h.app.request('/v1/issued-documents', { headers: conn.headers() });
    expect(off.status, await off.clone().text()).toBe(404);
    const post = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: '2026-10-25', currency: 'ILS', language: 'ar', customerId: randomUUID(), lines: [{ description: 'x', kind: 'SERVICE', quantity: '1', unitPrice: '10.00' }] }, { ...conn.headers(), ...idem() }));
    expect(post.status, await post.clone().text()).toBe(404);
  });

  it('refuses a missing header, a wrong key, a bad signature, wrong aud/iss/sub/tid, an expired or too-long assertion, a stale two-step and a replay (AC3, AC4)', async () => {
    const ctx = await setup();
    await refusedWith(await issueAs(ctx, invoice(ctx), null), 'TWO_STEP_REQUIRED');
    const stranger = await signingKey('step-1');
    await refusedWith(await issueAs(ctx, invoice(ctx), await assertion(ctx, {}, { key: stranger })), 'TWO_STEP_REQUIRED');
    await refusedWith(await issueAs(ctx, invoice(ctx), await assertion(ctx, {}, { kid: 'unknown' })), 'TWO_STEP_REQUIRED');
    for (const over of [{ aud: 'mtb3a' }, { iss: 'someone-else' }, { sub: randomUUID() }, { tid: 'tenant-other' }, { amr: [] }, { amr: ['pwd'] }]) {
      await refusedWith(await issueAs(ctx, invoice(ctx), await assertion(ctx, over)), 'TWO_STEP_REQUIRED');
    }
    const now = Math.floor(ctx.h.now().getTime() / 1000);
    await refusedWith(await issueAs(ctx, invoice(ctx), await assertion(ctx, { iat: now - 400, exp: now - 100 })), 'TWO_STEP_REQUIRED');
    await refusedWith(await issueAs(ctx, invoice(ctx), await assertion(ctx, {}, { lifetime: 301 })), 'TWO_STEP_REQUIRED');
    await refusedWith(await issueAs(ctx, invoice(ctx), await assertion(ctx, {}, { authAgo: 13 * 3600 })), 'TWO_STEP_REQUIRED');
    const once = await assertion(ctx);
    expect((await issueAs(ctx, invoice(ctx), once)).status).toBe(201);
    await refusedWith(await issueAs(ctx, invoice(ctx), once), 'TWO_STEP_REQUIRED');
    expect((await read(await ctx.h.app.request('/v1/issued-documents', { headers: ctx.conn.headers() }))).items).toHaveLength(1);
  });

  it('a rotated key keeps verifying for 24 hours, then stops (AC1)', async () => {
    const ctx = await setup();
    const next = await signingKey('step-2');
    expect(await read(await register(ctx.h, ctx.firm, next))).toMatchObject({ kid: 'step-2', created: true, previousValidUntil: expect.any(String) });
    expect((await issueAs(ctx, invoice(ctx), await assertion(ctx))).status).toBe(201);
    expect((await issueAs(ctx, invoice(ctx), await assertion(ctx, {}, { key: next }))).status).toBe(201);
    // 25 hours on (past the access token's life, so read the keys the check would use): only the new key verifies.
    const integration = await ctx.h.store.integrations.findByProviderAndTenant('MALAFAT', ctx.firm.tenant);
    const later = new Date(ctx.h.now().getTime() + 25 * 3600_000);
    expect((await ctx.h.store.stepUp.usableKeys(integration!.id, later)).map((k) => k.kid)).toEqual(['step-2']);
  });

  it('the Tax Authority connect from Malafat needs the assertion too (requireTwoFactor, delegated branch)', async () => {
    const ctx = await setup();
    const res = await ctx.h.app.request('/v1/issuer', json(ISSUER, ctx.conn.headers(), 'PUT'));
    await refusedWith(res, 'TWO_STEP_REQUIRED');
  });
});

describe('verifyMalafatStepUp (pure)', () => {
  it('accepts a good assertion and names its amr; publicStepUpJwk keeps only the public part', async () => {
    const key = await signingKey('k');
    const via = { clientId: 'client', grantId: 'g', tenantId: 't', organizationId: 'o', scopes: ['read', 'write'] };
    const now = new Date('2026-12-11T10:00:00Z');
    const s = Math.floor(now.getTime() / 1000);
    const token = await new SignJWT({ iss: 'client', aud: 'mtb3a-issuing', sub: 'u', tid: 't', amr: ['webauthn'], auth_time: s - 10, iat: s, exp: s + 60, jti: 'j1' }).setProtectedHeader({ alg: 'ES256', kid: 'k' }).sign(key.privateKey);
    const keys = [{ id: 'x', integrationId: 'i', kid: 'k', jwk: publicStepUpJwk(key.jwk as Record<string, unknown>)!.jwk, createdAt: now, retiredAt: null }];
    expect(await verifyMalafatStepUp(token, { via, userId: 'u', now, keys })).toMatchObject({ amr: ['webauthn'], jti: 'j1' });
    await expect(verifyMalafatStepUp(token, { via, userId: 'other', now, keys })).rejects.toMatchObject({ details: { reason: 'TWO_STEP_REQUIRED' } });
    await expect(verifyMalafatStepUp('not-a-jws', { via, userId: 'u', now, keys })).rejects.toMatchObject({ details: { reason: 'TWO_STEP_REQUIRED' } });
    expect(publicStepUpJwk({ ...key.jwk, d: 'secret' })).toBeNull();
  });
});
