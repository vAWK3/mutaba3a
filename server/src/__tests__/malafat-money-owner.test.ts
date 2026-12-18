import { describe, expect, it } from 'vitest';
import { SCOPES } from '../auth/scopes.js';
import { profileWriterOf } from '../auth/writability.js';
import { malafatBlocksMoney } from '../personal-profile.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { AppDependencies } from '../app.js';
import { delegatedHarness, lawyer, malafatFirm, type DelegatedHarness, type MalafatFirm } from './helpers/delegated.js';
import { ADMIN, json, read } from './helpers/oauth-agent.js';
import { harness as operatorHarness, json as opJson, operator, post, read as opRead, type Harness } from './helpers/operator-harness.js';

/**
 * MUT-1899 (ADR-649 d7): the operator's per-profile switch "MTB3A owns the money". Off, a Malafat-synced profile is
 * Malafat's ledger as before; on, the profile's writer of record is not Malafat and the money guards open.
 */

const idem = () => ({ 'idempotency-key': `key-${Math.random().toString(36).slice(2, 12)}-${Date.now()}` });

async function firmWithInbox() {
  const app: Partial<AppDependencies> = {
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    attachmentScan: true,
    receiptReading: { ocr: { read: async () => ({ engine: 'test', lines: [], pages: 1 }) }, dispatcher: { enqueue: async () => undefined } },
    receiptReadVerifier: { verify: async (authorization) => authorization === 'Bearer google-oidc' },
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    planCheckout: true,
    invoiceInbox: { dispatcher: new InlineDispatcher(), forAll: true },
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

describe('malafatBlocksMoney (ADR-649 d7)', () => {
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

  it('a client Malafat wrote is refused 409 MALAFAT_SOURCED to a session, one made here is editable (the hold)', async () => {
    const { h, firm, as } = await firmWithInbox();
    const key = { authorization: `Bearer ${firm.orgKey}` };
    const fromMalafat = await read(await h.app.request('/v1/customers', json({ name: 'Haddad', externalReference: { provider: 'MALAFAT', externalId: `c-${Math.random()}` } }, { ...key, ...idem() })));
    await switchOn(h, firm);
    const own = await read(await h.app.request('/v1/customers', json({ name: 'Cohen' }, { ...as, ...idem() })));
    const patch = (id: string, version: number) => h.app.request(`/v1/customers/${id}`, json({ phone: '0501234567' }, { ...as, 'if-match': String(version) }, 'PATCH'));
    expect((await patch(own.id, own.version)).status).toBe(200);
    const refused = await patch(fromMalafat.id, fromMalafat.version);
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'MALAFAT_SOURCED' });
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
