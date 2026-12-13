import { describe, expect, it } from 'vitest';
import { PARTNER_ENTITLEMENT_KEYS } from '../platform/entitlements/read.js';
import { ADMIN, harness, json, read, type Harness } from './helpers/operator-harness.js';

/** MUT-1881 follow-up (ADR-514 d4, ADR-541 §6, ADR-547): the partner entitlements read. */

const TOKEN = 'mthool-service-token-with-at-least-32-chars';
const withToken = () => harness({ partnerServiceTokens: { MTHOOL: TOKEN } });
let seq = 0;

async function connectedProfile(h: Harness, tenant = `ent-${++seq}`) {
  const org = await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
  await h.store.integrations.connect({ organizationId: org.id, provider: 'MTHOOL', externalTenantId: tenant, displayName: 'Firm', connectedByApiKeyId: null, at: h.clock.now });
  return org.id as string;
}
const get = (h: Harness, query: string, token: string | null = TOKEN, provider = 'MTHOOL') =>
  h.app.request(`/partner/v1/${provider}/entitlements${query}`, { headers: token ? { 'x-service-token': token } : {} });

describe('GET /partner/v1/{provider}/entitlements?profileId=', () => {
  it('answers every known key for a profile the app is connected to; hr.work_hours is listed first', async () => {
    const h = withToken();
    const id = await connectedProfile(h);
    const res = await get(h, `?profileId=${id}`);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.profileId).toBe(id);
    expect(body.entitlements.map((e: { key: string }) => e.key)).toEqual([...PARTNER_ENTITLEMENT_KEYS]);
    expect(PARTNER_ENTITLEMENT_KEYS[0]).toBe('hr.work_hours');
    for (const e of body.entitlements) expect(typeof e.granted).toBe('boolean');
  });

  it('grants nothing for an unknown key, and answers only the key asked for', async () => {
    const h = withToken();
    const id = await connectedProfile(h);
    const body = await read(await get(h, `?profileId=${id}&key=no.such.key`));
    expect(body.entitlements).toEqual([{ key: 'no.such.key', granted: false }]);
    const one = await read(await get(h, `?profileId=${id}&key=hr.work_hours`));
    expect(one.entitlements).toHaveLength(1);
    expect(one.entitlements[0].key).toBe('hr.work_hours');
  });

  it('is 404 for a profile this app is not connected to, an unknown one, and a disconnected one', async () => {
    const h = withToken();
    const id = await connectedProfile(h);
    const other = await read(await h.app.request('/admin/v1/organizations', json({ name: 'Elsewhere', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
    expect((await get(h, `?profileId=${other.id}`)).status).toBe(404);
    expect((await get(h, '?profileId=00000000-0000-4000-8000-000000000001')).status).toBe(404);
    const integration = await h.store.integrations.findByOrganizationAndProvider(id, 'MTHOOL');
    await h.store.integrations.disconnect(integration!.id, h.clock.now);
    expect((await get(h, `?profileId=${id}`)).status).toBe(404);
  });

  it('needs the app’s service token, and a profileId', async () => {
    const h = withToken();
    const id = await connectedProfile(h);
    expect((await get(h, `?profileId=${id}`, null)).status).toBe(401);
    expect((await get(h, `?profileId=${id}`, 'wrong-token-with-at-least-32-characters!!')).status).toBe(401);
    expect((await get(h, '')).status).toBe(422);
    expect((await get(h, '?profileId=not-a-uuid')).status).toBe(422);
    expect((await get(harness(), `?profileId=${id}`)).status).toBe(503);
  });
});
