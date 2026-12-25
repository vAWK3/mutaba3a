import { describe, expect, it } from 'vitest';
import type { IntegrationProvider } from '../repositories/ports.js';
import { accountantHarness, businessOf, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/** MUT-2620: GET /v1/me/business-apps — the apps connected to the businesses a person owns, for that person only. */

async function connect(h: AccountantHarness, organizationId: string, provider: IntegrationProvider, scopes: string[] | null = null) {
  if (scopes) {
    await h.store.apiKeys.create({ organizationId, provider, name: 'key', environment: 'test', prefix: `mk_${provider}_${organizationId}`.slice(0, 40), keyHash: `hash-${provider}-${organizationId}`, scopes: scopes as never, expiresAt: null });
  }
  return h.store.integrations.connect({ organizationId, provider, externalTenantId: `${provider}-${organizationId}`, displayName: 'Firm', connectedByApiKeyId: null as never, at: h.now() });
}
const apps = async (h: AccountantHarness, p: Person) => {
  const res = await h.app.request('/v1/me/business-apps', { headers: p.auth });
  expect(res.status).toBe(200);
  return (await read(res)).items as { app: string; businesses: { profileId: string; name: string }[]; access: { area: string; write: boolean }[] }[];
};

async function world(serviceTokens = {}) {
  const h = accountantHarness({ partnerServiceTokens: serviceTokens });
  const owner = await person(h);
  const studio = await businessOf(h, owner, 'Haddad Studio');
  return { h, owner, studio };
}

describe('GET /v1/me/business-apps', () => {
  it('lists each connected app for the owner, with its businesses and what its keys can do', async () => {
    const { h, owner, studio } = await world();
    const second = await businessOf(h, owner, 'Amal Press');
    await connect(h, studio, 'MALAFAT', ['integration:read', 'customers:read', 'customers:write', 'payments:read']);
    await connect(h, second, 'MALAFAT', ['expenses:read']);
    await connect(h, studio, 'MTHOOL', ['integration:write', 'people:read', 'people:write']);
    const items = await apps(h, owner);
    expect(items.map((i) => i.app)).toEqual(['MALAFAT', 'MTHOOL']);
    expect(items[0]!.businesses.map((b) => b.name)).toEqual(['Amal Press', 'Haddad Studio']);
    expect(items[0]!.access).toEqual([{ area: 'clients', write: true }, { area: 'payments', write: false }, { area: 'expenses', write: false }]);
    expect(items[1]!.access).toEqual([{ area: 'employees', write: true }]);
  });

  it('adds what the service token may do only where the server has one (Makhzan holds no key)', async () => {
    const bare = await world();
    await connect(bare.h, bare.studio, 'DOCS');
    expect((await apps(bare.h, bare.owner))[0]).toMatchObject({ app: 'DOCS', access: [] });
    const set = await world({ DOCS: 'docs-service-token-with-at-least-32-characters' });
    await connect(set.h, set.studio, 'DOCS');
    expect((await apps(set.h, set.owner))[0]).toMatchObject({ app: 'DOCS', access: [{ area: 'plan', write: false }] });
  });

  it('shows nothing to a member who does not own the business, nor to its accountant', async () => {
    const { h, owner, studio } = await world();
    await connect(h, studio, 'MALAFAT', ['customers:read']);
    for (const role of ['SUBMITTER', 'BOOKKEEPER'] as const) {
      const member = await person(h);
      await h.store.memberships.grant(member.userId, studio, h.now());
      await reroleMember(h.store, member.userId, studio, role);
      expect(await apps(h, member), role).toEqual([]);
    }
    const accountant = await shared(h, owner, studio);
    expect(await apps(h, accountant)).toEqual([]);
    expect(await apps(h, owner)).toHaveLength(1);
  });

  it('drops a disconnected app and a revoked key', async () => {
    const { h, owner, studio } = await world();
    const malafat = await connect(h, studio, 'MALAFAT', ['customers:read']);
    await connect(h, studio, 'MTHOOL', ['people:read']);
    await h.store.integrations.disconnect(malafat.id, h.now());
    for (const key of await h.store.apiKeys.listByOrganization(studio)) await h.store.apiKeys.revoke(key.id, 'test', h.now());
    expect(await apps(h, owner)).toEqual([expect.objectContaining({ app: 'MTHOOL', access: [] })]);
  });

  it('is a signed-in person’s only', async () => {
    const h = accountantHarness();
    expect((await h.app.request('/v1/me/business-apps')).status).toBe(401);
  });
});
