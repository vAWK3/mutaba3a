import { describe, expect, it } from 'vitest';
import { agentWriteGate } from '../auth/billing-gate.js';
import { SCOPES } from '../auth/scopes.js';
import { profileWriterOf } from '../auth/writability.js';
import { malafatBlocksMoney } from '../personal-profile.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { AppDependencies } from '../app.js';
import { addExpense, delegatedHarness, lawyer, malafatFirm, type DelegatedHarness, type MalafatFirm } from './helpers/delegated.js';
import { ADMIN, json, read } from './helpers/oauth-agent.js';
import { harness as operatorHarness, json as opJson, operator, post, read as opRead, type Harness } from './helpers/operator-harness.js';

/**
 * MUT-1899 (ADR-662 d7): the operator's per-profile switch "MTB3A owns the money". Off, a Malafat-synced profile is
 * Malafat's ledger as before; on, the profile's writer of record is not Malafat and the money guards open.
 */

const idem = () => ({ 'idempotency-key': `key-${Math.random().toString(36).slice(2, 12)}-${Date.now()}` });

async function firmWithInbox(extra: Partial<AppDependencies> = {}) {
  const app: Partial<AppDependencies> = {
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    attachmentScan: true,
    receiptReading: { ocr: { read: async () => ({ engine: 'test', lines: [], pages: 1 }) }, dispatcher: { enqueue: async () => undefined } },
    receiptReadVerifier: { verify: async (authorization) => authorization === 'Bearer google-oidc' },
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    planCheckout: true,
    paymentsOpen: true,
    invoiceInbox: { dispatcher: new InlineDispatcher(), forAll: true },
    ...extra,
  };
  const h = await delegatedHarness({ app });
  const firm = await malafatFirm(h);
  const partner = await lawyer(h, firm, 'PARTNER');
  return { h, firm, partner, as: { ...partner.cookie, 'x-mutaba3a-profile': firm.organizationId } };
}

async function switchOn(h: DelegatedHarness, firm: MalafatFirm, enabled = true) {
  const org = await h.store.organizations.setMoneyOwnerMtb3a({ id: firm.organizationId, enabled, at: h.now(), audit: [] });
  expect(org).not.toBeNull();
}

describe('malafatBlocksMoney (ADR-662 d7)', () => {
  const org = (memberSyncAt: Date | null, moneyOwnerMtb3aAt: Date | null) => ({ memberSyncAt, moneyOwnerMtb3aAt });
  const at = new Date('2026-12-18T10:00:00Z');
  it('blocks only a Malafat-synced profile whose switch is off', () => {
    expect(malafatBlocksMoney(org(at, null))).toBe(true);
    expect(malafatBlocksMoney(org(at, at))).toBe(false);
    expect(malafatBlocksMoney(org(null, null))).toBe(false);
    expect(malafatBlocksMoney(org(null, at))).toBe(false);
  });
});

describe('profileWriterOf with the switch', () => {
  it('is MALAFAT while connected and off, null when switched on, and MALAFAT again when switched off', async () => {
    const { h, firm } = await firmWithInbox();
    expect(await profileWriterOf(h.store, firm.organizationId)).toBe('MALAFAT');
    await switchOn(h, firm);
    expect(await profileWriterOf(h.store, firm.organizationId)).toBeNull();
    await switchOn(h, firm, false);
    expect(await profileWriterOf(h.store, firm.organizationId)).toBe('MALAFAT');
  });

  it('is unchanged for another Malafat firm', async () => {
    const { h, firm } = await firmWithInbox();
    const other = await malafatFirm(h);
    await switchOn(h, firm);
    expect(await profileWriterOf(h.store, other.organizationId)).toBe('MALAFAT');
  });
});

describe('the invoice inbox on a Malafat-synced profile', () => {
  it('is refused 403 PROFILE_KIND_NOT_ALLOWED (MALAFAT_FIRM) while the switch is off', async () => {
    const { h, as } = await firmWithInbox();
    const res = await h.app.request('/v1/income-invoices/counts', { headers: as });
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'PROFILE_KIND_NOT_ALLOWED', details: { profileKind: 'MALAFAT_FIRM' } });
  });

  it('opens once the switch is on', async () => {
    const { h, firm, as } = await firmWithInbox();
    await switchOn(h, firm);
    const res = await h.app.request('/v1/income-invoices/counts', { headers: as });
    expect(res.status, await res.clone().text()).toBe(200);
  });

  it('stays refused on another Malafat firm', async () => {
    const { h, firm } = await firmWithInbox();
    const other = await malafatFirm(h);
    const otherPartner = await lawyer(h, other, 'PARTNER');
    await switchOn(h, firm);
    const res = await h.app.request('/v1/income-invoices/counts', { headers: { ...otherPartner.cookie, 'x-mutaba3a-profile': other.organizationId } });
    expect(res.status).toBe(403);
  });
});

describe('writing on a switched profile', () => {
  it('a session may write customers only once the switch is on (customers are read-only for a session while Malafat is the writer)', async () => {
    const { h, firm, as } = await firmWithInbox();
    const before = await h.app.request('/v1/customers', json({ name: 'Cohen' }, { ...as, ...idem() }));
    expect(before.status).toBe(403);
    expect((await read(before)).error.code).toBe('READ_ONLY_PROFILE');
    await switchOn(h, firm);
    const after = await h.app.request('/v1/customers', json({ name: 'Cohen' }, { ...as, ...idem() }));
    expect(after.status, await after.clone().text()).toBe(201);
  });

  it('a client Malafat wrote is editable here once the switch is on (ADR-662 d8 lifted, 2026-12-18)', async () => {
    const { h, firm, as } = await firmWithInbox();
    const key = { authorization: `Bearer ${firm.orgKey}` };
    const fromMalafat = await read(await h.app.request('/v1/customers', json({ name: 'Haddad', externalReference: { provider: 'MALAFAT', externalId: `c-${Math.random()}` } }, { ...key, ...idem() })));
    await switchOn(h, firm);
    const res = await h.app.request(`/v1/customers/${fromMalafat.id}`, json({ phone: '0501234567' }, { ...as, 'if-match': String(fromMalafat.version) }, 'PATCH'));
    expect(res.status, await res.clone().text()).toBe(200);
  });

  it('a switched profile keeps Malafat-synced members read-only', async () => {
    const { h, firm, as } = await firmWithInbox();
    await switchOn(h, firm);
    const me = await read(await h.app.request('/v1/me', { headers: as }));
    const profile = (me.profiles as Array<{ id: string; managedInMalafat: boolean }>).find((p) => p.id === firm.organizationId);
    expect(profile?.managedInMalafat).toBe(true);
  });
});

describe('POST /v1/operator/organizations/{id}/money-owner', () => {
  const path = (organizationId: string) => `/v1/operator/organizations/${organizationId}/money-owner`;
  let seq = 0;

  async function malafatFed(h: Harness) {
    const tenant = `tenant-mo-${++seq}`;
    const org = await opRead(await h.app.request('/admin/v1/organizations', opJson({ name: `Firm ${seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    const key = await opRead(await h.app.request(`/admin/v1/organizations/${org.id}/api-keys`, opJson({ name: 'Malafat', scopes: SCOPES }, ADMIN)));
    const bind = await h.app.request('/v1/integration/bind', opJson({ provider: 'MALAFAT', externalTenantId: tenant, displayName: 'Firm' }, { authorization: `Bearer ${key.secret}`, 'idempotency-key': `bind-${tenant}-0001` }));
    expect(bind.status).toBe(201);
    return { id: org.id as string, tenant };
  }

  it('turns it on and off, audited as the operator', async () => {
    const h = operatorHarness();
    const op = await operator(h);
    const firm = await malafatFed(h);
    const on = await post(h, path(firm.id), op.token, { enabled: true });
    expect(on.status, await on.clone().text()).toBe(200);
    expect(await opRead(on)).toMatchObject({ organizationId: firm.id, tenantId: firm.tenant, moneyOwnerMtb3aAt: expect.any(String) });
    expect((await h.store.organizations.getById(firm.id))?.moneyOwnerMtb3aAt).toBeInstanceOf(Date);
    const off = await opRead(await post(h, path(firm.id), op.token, { enabled: false }));
    expect(off).toMatchObject({ moneyOwnerMtb3aAt: null });
    expect((await h.store.organizations.getById(firm.id))?.moneyOwnerMtb3aAt).toBeNull();
    const actions = (await h.store.audit.listByOrganization(firm.id, 50)).filter((e) => e.action.startsWith('organization.money_owner')).map((e) => ({ action: e.action, actorType: e.actorType, actorId: e.actorId }));
    expect(actions).toEqual(
      expect.arrayContaining([
        { action: 'organization.money_owner_enabled', actorType: 'ADMIN', actorId: op.id },
        { action: 'organization.money_owner_disabled', actorType: 'ADMIN', actorId: op.id },
      ]),
    );
  });

  it('refuses a profile Malafat does not feed', async () => {
    const h = operatorHarness();
    const op = await operator(h);
    const org = await opRead(await h.app.request('/admin/v1/organizations', opJson({ name: 'Plain', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    const res = await post(h, path(org.id), op.token, { enabled: true });
    expect(res.status).toBe(409);
    expect((await opRead(res)).error.details).toMatchObject({ reason: 'NOT_MALAFAT_FED' });
  });

  it('answers 404 for an unknown organization', async () => {
    const h = operatorHarness();
    const op = await operator(h);
    const res = await post(h, path('00000000-0000-4000-8000-000000000000'), op.token, { enabled: true });
    expect(res.status).toBe(404);
  });
});

describe('MUT-1899 (ADR-662 d3, d5): the two-way link on a switched profile', () => {
  const ref = () => ({ provider: 'MALAFAT', externalId: `m-${Math.random().toString(36).slice(2)}` });
  const keyOf = (firm: MalafatFirm) => ({ authorization: `Bearer ${firm.orgKey}` });
  const feed = async (h: DelegatedHarness) => h.store.partnerEvents.feed('MALAFAT', { afterSeq: 0, limit: 500, at: h.now() });

  it('a client made here is announced to Malafat; Malafat’s own writes and an unswitched profile announce nothing', async () => {
    const { h, firm, as } = await firmWithInbox();
    const quiet = await read(await h.app.request('/v1/customers', json({ name: 'Before' }, { ...keyOf(firm), ...idem() })));
    await switchOn(h, firm);
    const made = await read(await h.app.request('/v1/customers', json({ name: 'Cohen' }, { ...as, ...idem() })));
    await h.app.request(`/v1/customers/${made.id}`, json({ phone: '0501234567' }, { ...as, 'if-match': String(made.version) }, 'PATCH'));
    await h.app.request('/v1/customers', json({ name: 'From Malafat', externalReference: ref() }, { ...keyOf(firm), ...idem() }));
    const events = (await feed(h)).filter((e) => e.organizationId === firm.organizationId);
    expect(events.map((e) => [e.type, e.entityId, e.version])).toEqual([
      ['customer.changed', made.id, 1],
      ['customer.changed', made.id, 2],
    ]);
    expect(events.some((e) => e.entityId === quiet.id)).toBe(false);
  });

  it('Malafat’s link adopts the customer with the same tax ID instead of a second copy', async () => {
    const { h, firm, as } = await firmWithInbox();
    await switchOn(h, firm);
    const made = await read(await h.app.request('/v1/customers', json({ name: 'Gamma Ltd', kind: 'BUSINESS', taxId: '512345679' }, { ...as, ...idem() })));
    const linked = await h.app.request('/v1/customers', json({ name: 'Gamma', taxId: '512345679', externalReference: ref() }, { ...keyOf(firm), ...idem() }));
    expect(linked.status, await linked.clone().text()).toBe(200);
    const body = await read(linked);
    expect(body.id).toBe(made.id);
    expect(body.externalReference).toMatchObject({ provider: 'MALAFAT' });
  });

  it('linkTo adopts a named customer once; a second Malafat record for it is 409 ALREADY_LINKED', async () => {
    const { h, firm, as } = await firmWithInbox();
    await switchOn(h, firm);
    const made = await read(await h.app.request('/v1/customers', json({ name: 'Levi' }, { ...as, ...idem() })));
    const first = await h.app.request('/v1/customers', json({ name: 'Levi', externalReference: ref(), linkTo: made.id }, { ...keyOf(firm), ...idem() }));
    expect(first.status, await first.clone().text()).toBe(200);
    const second = await h.app.request('/v1/customers', json({ name: 'Levi', externalReference: ref(), linkTo: made.id }, { ...keyOf(firm), ...idem() }));
    expect(second.status).toBe(409);
    expect((await read(second)).error.details).toMatchObject({ reason: 'ALREADY_LINKED' });
  });

  it('a client and matter Malafat made from these, by their ids, are linked by whatever it sends next: no second one (MAL-1935)', async () => {
    const { h, firm, as } = await firmWithInbox();
    await switchOn(h, firm);
    const made = async (path: string, body: object) => (await read(await h.app.request(path, json(body, { ...as, ...idem() })))).id as string;
    const send = (path: string, body: object) => h.app.request(path, json(body, { ...keyOf(firm), ...idem() }));
    const named = (externalId: string) => ({ externalReference: { provider: 'MALAFAT', externalId } });

    const client = await made('/v1/customers', { name: 'Haddad' });
    const matter = await made('/v1/projects', { name: 'Lease', customerId: client, currency: 'ILS' });
    const linked = await send('/v1/customers', { name: 'Haddad (renamed)', ...named(client) });
    expect(linked.status, await linked.clone().text()).toBe(200);
    expect((await read(linked)).id).toBe(client);
    const under = await send('/v1/projects', { name: '9/2 — Lease', customerId: client, currency: 'ILS', ...named(matter) });
    expect(under.status, await under.clone().text()).toBe(200);
    expect((await read(under)).id).toBe(matter);

    const other = await made('/v1/customers', { name: 'Levi' });
    const lease = await made('/v1/projects', { name: 'Lease', customerId: other, currency: 'ILS' });
    const rows = [
      { entityType: 'CUSTOMER', externalId: other, name: 'Levi' },
      { entityType: 'PROJECT', externalId: lease, name: 'Lease', currency: 'ILS', customerExternalId: other },
    ];
    const { previewToken } = await read(await send('/v1/import/preview', { provider: 'MALAFAT', rows }));
    const commit = await read(await send('/v1/import/commit', { provider: 'MALAFAT', rows, previewToken }));
    expect(commit.rows).toMatchObject([{ outcome: 'linked', id: other }, { outcome: 'linked', id: lease }]);
    expect((await read(await h.app.request('/v1/customers', { headers: as }))).items).toHaveLength(2);
  });

  it('GET /v1/integration tells Malafat whether MTB3A owns the money', async () => {
    const { h, firm } = await firmWithInbox();
    expect((await read(await h.app.request('/v1/integration', { headers: keyOf(firm) }))).moneyInMtb3a).toBe(false);
    await switchOn(h, firm);
    expect((await read(await h.app.request('/v1/integration', { headers: keyOf(firm) }))).moneyInMtb3a).toBe(true);
  });

  it('linkTo is refused on a profile whose money Malafat still owns', async () => {
    const { h, firm } = await firmWithInbox();
    const made = await read(await h.app.request('/v1/customers', json({ name: 'Levi', externalReference: ref() }, { ...keyOf(firm), ...idem() })));
    const res = await h.app.request('/v1/customers', json({ name: 'Levi', externalReference: ref(), linkTo: made.id }, { ...keyOf(firm), ...idem() }));
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'LINK_NOT_ALLOWED' });
  });

  it('a matter made here is announced as matter.created, and Malafat adopts it with linkTo', async () => {
    const { h, firm, as } = await firmWithInbox();
    await switchOn(h, firm);
    const client = await read(await h.app.request('/v1/customers', json({ name: 'Haddad' }, { ...as, ...idem() })));
    const matter = await h.app.request('/v1/projects', json({ name: 'Retainer 2027', customerId: client.id, currency: 'ILS' }, { ...as, ...idem() }));
    expect(matter.status, await matter.clone().text()).toBe(201);
    const project = await read(matter);
    const events = (await feed(h)).filter((e) => e.type === 'matter.created');
    expect(events.map((e) => e.entityId)).toEqual([project.id]);
    const adopted = await h.app.request('/v1/projects', json({ name: 'M-12 — Retainer 2027', customerId: client.id, currency: 'ILS', externalReference: ref(), linkTo: project.id }, { ...keyOf(firm), ...idem() }));
    expect(adopted.status, await adopted.clone().text()).toBe(200);
    expect((await read(adopted)).id).toBe(project.id);
  });

  it('a project with no customer is not announced: Malafat has no client to put it under (MUT-1456)', async () => {
    const { h, firm, as } = await firmWithInbox({ projectsV2: true });
    await switchOn(h, firm);
    const made = await h.app.request('/v1/projects', json({ name: 'Office move' }, { ...as, ...idem() }));
    expect(made.status, await made.clone().text()).toBe(201);
    expect((await feed(h)).filter((e) => e.type === 'matter.created')).toEqual([]);
  });
});


describe('MUT-2667: the lapse gate on a connected firm that nothing else covers', () => {
  async function seen(switched: boolean, { connected = true } = {}) {
    const ctx = await firmWithInbox({ billingGate: true });
    const { h, firm, as } = ctx;
    if (switched) await switchOn(h, firm);
    if (!connected) await h.store.integrations.disconnect(firm.integrationId, h.now());
    const me = await read(await h.app.request('/v1/me', { headers: as }));
    const profile = (me.profiles as Array<{ id: string; billing: { state: string; source: string } }>).find((p) => p.id === firm.organizationId)!;
    const write = await addExpense(h, as);
    const organization = (await h.store.organizations.getById(firm.organizationId))!;
    return { ...ctx, billing: profile.billing, write, organization };
  }

  it.each([false, true])('writes, and /v1/me says so too (money switch on: %s)', async (switched) => {
    const { h, billing, write, organization } = await seen(switched);
    expect(organization.ownerUserId).toBeNull();
    expect(billing).toMatchObject({ state: 'ACTIVE', source: 'MALAFAT' });
    expect(write.status, await write.clone().text()).toBe(201);
    await expect(agentWriteGate(h.store, organization, h.now(), true)).resolves.toBeUndefined();
  });

  it('makes a matter once the switch is on', async () => {
    const { h, as } = await seen(true);
    const customer = await h.app.request('/v1/customers', json({ name: 'Haddad' }, { ...as, ...idem() }));
    expect(customer.status, await customer.clone().text()).toBe(201);
    const matter = await h.app.request('/v1/projects', json({ name: 'Retainer', customerId: (await read(customer)).id, currency: 'ILS', isMatter: true }, { ...as, ...idem() }));
    expect(matter.status, await matter.clone().text()).toBe(201);
  });

  it.each([false, true])('is refused 402 once disconnected, as /v1/me says (money switch on: %s)', async (switched) => {
    const { h, billing, write, organization } = await seen(switched, { connected: false });
    expect(billing).toMatchObject({ state: 'READ_ONLY', source: 'NONE' });
    expect(write.status).toBe(402);
    expect((await read(write)).error).toMatchObject({ code: 'SUBSCRIPTION_LAPSED', details: { state: 'READ_ONLY', source: 'NONE' } });
    await expect(agentWriteGate(h.store, organization, h.now(), true)).rejects.toMatchObject({ code: 'SUBSCRIPTION_LAPSED' });
  });
});
