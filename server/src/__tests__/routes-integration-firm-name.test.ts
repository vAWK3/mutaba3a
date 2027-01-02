import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { delegatedHarness, malafatFirm, type DelegatedHarness, type MalafatFirm } from './helpers/delegated.js';
import { json, read } from './helpers/oauth-agent.js';

/** MAL-2041: Malafat sends a managed firm's new main name, with the firm's own key, as it syncs the members. */

const rename = (h: DelegatedHarness, key: string | null, body: unknown) =>
  h.app.request('/v1/integration/firm-name', json(body, key ? { authorization: `Bearer ${key}` } : {}, 'PUT'));
const sync = (h: DelegatedHarness, firm: MalafatFirm) =>
  h.app.request('/v1/integration/members', json({ members: [{ subject: 'm-1', email: 'rana@sader.law', role: 'PARTNER' }] }, { authorization: `Bearer ${firm.orgKey}`, 'idempotency-key': `sync-${randomUUID()}` }, 'PUT'));
const org = async (h: DelegatedHarness, id: string) => (await h.store.organizations.getById(id))!;

async function setup() {
  const h = await delegatedHarness({ accountantAccess: true, shareLinks: true });
  const firm = await malafatFirm(h);
  expect((await sync(h, firm)).status).toBe(200);
  return { h, firm };
}

describe('PUT /v1/integration/firm-name', () => {
  it('renames the firm once, audited as its key, and the same name again writes nothing', async () => {
    const { h, firm } = await setup();
    const before = await org(h, firm.organizationId);
    const res = await rename(h, firm.orgKey, { name: '  Sader & Partners  ' });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await read(res)).toEqual({ name: 'Sader & Partners', changed: true });
    const after = await org(h, firm.organizationId);
    expect(after).toMatchObject({ name: 'Sader & Partners', version: before.version + 1 });
    expect(await read(await rename(h, firm.orgKey, { name: 'Sader & Partners' }))).toEqual({ name: 'Sader & Partners', changed: false });
    expect((await org(h, firm.organizationId)).version).toBe(after.version);
    const rows = (await h.store.audit.listByOrganization(firm.organizationId, 100)).filter((e) => e.action === 'organization.updated');
    expect(rows.map((e) => [e.actorType, e.metadata])).toEqual([['API_KEY', { fields: ['name'], via: 'MALAFAT' }]]);
  });

  it('renames only the key’s own firm: a second firm keeps its name, and no field names a business', async () => {
    const { h, firm } = await setup();
    const other = await malafatFirm(h);
    expect((await sync(h, other)).status).toBe(200);
    const name = (await org(h, other.organizationId)).name;
    expect((await rename(h, firm.orgKey, { name: 'Mine', organizationId: other.organizationId })).status).toBe(422);
    expect((await rename(h, firm.orgKey, { name: 'Mine' })).status).toBe(200);
    expect((await org(h, other.organizationId)).name).toBe(name);
  });

  it('refuses no key, and a business Malafat never synced', async () => {
    const h = await delegatedHarness({ accountantAccess: true, shareLinks: true });
    const firm = await malafatFirm(h);
    const name = (await org(h, firm.organizationId)).name;
    expect((await rename(h, null, { name: 'Other' })).status).toBe(401);
    const res = await rename(h, firm.orgKey, { name: 'Other' });
    expect([res.status, (await read(res)).error.details.reason]).toEqual([409, 'NOT_A_MALAFAT_FIRM']);
    expect((await org(h, firm.organizationId)).name).toBe(name);
  });

  it.each([{}, { name: '' }, { name: '   ' }, { name: 'x'.repeat(201) }, { name: null }])('refuses a bad name (%o)', async (body) => {
    const { h, firm } = await setup();
    const name = (await org(h, firm.organizationId)).name;
    expect((await rename(h, firm.orgKey, body)).status).toBe(422);
    expect((await org(h, firm.organizationId)).name).toBe(name);
  });
});
