import { describe, expect, it } from 'vitest';
import { DEVICE_ONLY_SCOPES, isKeyScope, MALAFAT_OPTIONAL_SCOPES, MALAFAT_REQUIRED_SCOPES, SCOPES, SERVICE_ONLY_SCOPES, SETUP_ONLY_SCOPES, SESSION_ONLY_SCOPES } from '../auth/scopes.js';
import { allowedScopes, CREDENTIAL_KINDS, hasCapability, INTEGRATION_PROVIDERS, PARTNER_APPS, partnerScopeTable } from '../platform/partner-apps.js';
import { authorizeDelegated, connectDelegated, delegatedHarness, lawyer, malafatFirm, refreshDelegated } from './helpers/delegated.js';
import { ADMIN, harness, json, read, type Harness } from './helpers/operator-harness.js';

/** MUT-1752 (ADR-518 d4-d6): every credential a partner app holds is limited by one table. */

describe('the scope table', () => {
  it('is this, exactly', () => {
    const keyOf = (app: 'MTHOOL' | 'SONDOK') => [...PARTNER_APPS[app].scopes.required, ...PARTNER_APPS[app].scopes.optional, 'entitlements:read', 'entitlements:grant', 'ledger:read', 'ledger:post'];
    const malafat = [...MALAFAT_REQUIRED_SCOPES, ...MALAFAT_OPTIONAL_SCOPES, 'entitlements:read', 'entitlements:grant', 'ledger:read', 'ledger:post'];
    const person = ['business:read', 'business:write', 'entitlements:read'];
    expect(partnerScopeTable()).toEqual({
      MALAFAT: { apiKey: malafat, service: [...malafat, 'money:read'], delegated: person, device: [] },
      MTHOOL: { apiKey: keyOf('MTHOOL'), service: [...keyOf('MTHOOL'), 'payroll:file', 'money:read'], delegated: person, device: [] },
      SONDOK: { apiKey: keyOf('SONDOK'), service: keyOf('SONDOK'), delegated: person, device: ['issuing:device', 'entitlements:read', 'ledger:post'] },
      // MUT-1843 (ADR-755): Makhzan asks what a business has, and nothing else.
      DOCS: { apiKey: [], service: ['entitlements:read'], delegated: [], device: [] },
    });
  });

  it('keeps a device’s scope off every other credential, and a session’s off all of them', () => {
    for (const app of INTEGRATION_PROVIDERS) {
      for (const kind of CREDENTIAL_KINDS) {
        const held = PARTNER_APPS[app].grants[kind] as readonly string[];
        if (kind !== 'device') for (const s of DEVICE_ONLY_SCOPES) expect(held).not.toContain(s);
        // MUT-2431: nor a service token's off the token.
        if (kind !== 'service') for (const s of SERVICE_ONLY_SCOPES) expect(held).not.toContain(s);
        // MUT-2505: the setup's own permissions are a service token's too.
        if (kind !== 'service') for (const s of SETUP_ONLY_SCOPES) expect(held).not.toContain(s);
        for (const s of SESSION_ONLY_SCOPES) expect(held).not.toContain(s);
        for (const s of held) expect(isKeyScope(s) || ([...DEVICE_ONLY_SCOPES, ...SERVICE_ONLY_SCOPES, ...SETUP_ONLY_SCOPES] as readonly string[]).includes(s)).toBe(true);
      }
      expect(PARTNER_APPS[app].grants.device.length > 0).toBe(hasCapability(app, 'devices'));
      expect(PARTNER_APPS[app].grants.delegated).not.toContain('ledger:read');
      expect(PARTNER_APPS[app].grants.delegated).not.toContain('ledger:post');
    }
  });

  it('refuses the whole request for one scope outside the set, and never widens past what was approved', () => {
    expect(allowedScopes({ provider: 'SONDOK', kind: 'device', requested: ['issuing:device', 'payments:write'] })).toEqual({ ok: false, notAllowed: ['payments:write'] });
    expect(allowedScopes({ provider: 'MTHOOL', kind: 'device', requested: ['issuing:device'] })).toEqual({ ok: false, notAllowed: ['issuing:device'] });
    expect(allowedScopes({ provider: 'SONDOK', kind: 'device', requested: ['issuing:device', 'ledger:post', 'issuing:device'], approved: ['issuing:device', 'payments:write'] })).toEqual({ ok: true, scopes: ['issuing:device'] });
    expect(allowedScopes({ provider: 'SONDOK', kind: 'device', requested: ['issuing:device'], approved: [] })).toEqual({ ok: true, scopes: [] });
  });
});

describe('issuing an API key', () => {
  let n = 0;
  const org = async (h: Harness) => (await read(await h.app.request('/admin/v1/organizations', json({ name: `S ${++n}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
  const issue = (h: Harness, id: string, body: Record<string, unknown>) => h.app.request(`/admin/v1/organizations/${id}/api-keys`, json({ name: 'k', ...body }, ADMIN));

  it('refuses a scope of another app by name, and issues nothing', async () => {
    const h = harness();
    const id = await org(h);
    for (const [provider, scopes, notAllowed] of [
      ['MALAFAT', ['integration:read', 'people:read'], ['people:read']],
      ['MTHOOL', ['people:read', 'payments:write', 'audit:read'], ['payments:write', 'audit:read']],
      ['SONDOK', ['integration:read', 'people:read', 'customers:read'], ['people:read', 'customers:read']],
    ] as const) {
      const res = await issue(h, id, { provider, scopes });
      expect(res.status).toBe(400);
      expect((await read(res)).error).toMatchObject({ code: 'SCOPE_NOT_ALLOWED_FOR_APP', details: { provider, kind: 'apiKey', scopes: notAllowed } });
    }
    expect(await h.store.apiKeys.listByOrganization(id)).toEqual([]);
  });

  it('never issues a device’s or a session’s scope to a key (they are not in the vocabulary)', async () => {
    const h = harness();
    const id = await org(h);
    for (const scope of [...DEVICE_ONLY_SCOPES, ...SERVICE_ONLY_SCOPES, ...SESSION_ONLY_SCOPES]) expect((await issue(h, id, { provider: 'SONDOK', scopes: [scope] })).status).toBe(422);
  });

  it('issues each app the whole of its own set', async () => {
    const h = harness();
    const id = await org(h);
    // MUT-1843: Makhzan's key set is empty: it is issued none.
    for (const provider of INTEGRATION_PROVIDERS.filter((p) => PARTNER_APPS[p].grants.apiKey.length > 0)) expect((await issue(h, id, { provider, scopes: PARTNER_APPS[provider].grants.apiKey })).status).toBe(201);
  });

  it('still takes every published scope from a caller that names no app, as Malafat’s QA does', async () => {
    const h = harness();
    const id = await org(h);
    const res = await issue(h, id, { scopes: SCOPES });
    expect(res.status).toBe(201);
    expect((await read(res)).apiKey).toMatchObject({ provider: 'MALAFAT', scopes: [...SCOPES] });
  });
});

describe('a delegated token’s partner scopes', () => {
  const errorIn = (res: Response) => new URL(res.headers.get('location') ?? '').searchParams.get('error');

  it('asks for the app’s own delegated scopes beside read and write, and keeps them through a refresh', async () => {
    const h = await delegatedHarness();
    const firm = await malafatFirm(h);
    const p = await lawyer(h, firm);
    const conn = await connectDelegated(h, p, firm, { scope: 'read write entitlements:read' }, ['read', 'write']);
    expect(conn.scope).toBe('read write entitlements:read');
    expect((await read(await refreshDelegated(h, conn.refresh_token))).scope).toBe('read write entitlements:read');
  });

  it('is unchanged for Malafat’s requests today: none, or read and write', async () => {
    const h = await delegatedHarness();
    const firm = await malafatFirm(h);
    const p = await lawyer(h, firm);
    expect((await connectDelegated(h, p, firm)).scope).toBe('read write');
    expect((await connectDelegated(h, p, firm, { scope: 'read write' })).scope).toBe('read write');
  });

  it('refuses the books, a grant of add-ons, a device’s scope, and a partner scope without read', async () => {
    const h = await delegatedHarness();
    const firm = await malafatFirm(h);
    for (const scope of ['read write ledger:post', 'read ledger:read', 'read entitlements:grant', 'read issuing:device', 'read payroll:file', 'read payments:write', 'read nonsense:scope', 'write entitlements:read']) {
      const res = await authorizeDelegated(h, firm.tenant, { scope });
      expect(errorIn(res), scope).toBe('invalid_scope');
    }
  });

  it('never gives a public client (an agent) a partner scope', async () => {
    const h = await delegatedHarness();
    await h.store.oauth.createClient({ id: 'mcl_public', clientName: 'Agent', redirectUris: ['https://claude.ai/cb'], at: h.now() });
    const res = await authorizeDelegated(h, 't', { client_id: 'mcl_public', redirect_uri: 'https://claude.ai/cb', resource: `${new URL('/mcp', 'https://x').pathname}`, scope: 'read entitlements:read' });
    expect(errorIn(res)).toBe('invalid_scope');
  });
});

describe('registering a confidential client', () => {
  it('takes the app it acts for; Malafat when none is named', async () => {
    const h = await delegatedHarness();
    const register = (extra: object) => h.app.request('/admin/v1/oauth/confidential-clients', json({ name: 'App', redirectUris: ['https://app.example/cb'], jwksUri: 'https://app.example/jwks.json', ...extra }, ADMIN));
    expect((await read(await register({}))).provider).toBe('MALAFAT');
    const sondok = await read(await register({ provider: 'SONDOK' }));
    expect(sondok.provider).toBe('SONDOK');
    expect((await h.store.oauth.findClient(sondok.clientId))?.provider).toBe('SONDOK');
    expect((await register({ provider: 'NOPE' })).status).toBe(422);
  });
});
