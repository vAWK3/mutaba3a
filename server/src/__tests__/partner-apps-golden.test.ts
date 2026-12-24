import { describe, expect, it } from 'vitest';
import { ADMIN, accountantHarness, idem, json, read, type AccountantHarness, type Loose } from './helpers/accountants.js';

/**
 * MUT-1843 (ADR-755): Malafat's, Mthool's and Sondok's answers are what they were before Makhzan became an app. The
 * snapshot was written by the code before MUT-1843 (mac-main 68b3ae4e0 and its successors without it): a difference here
 * is a change to an app that is live. Update it only for a change made on purpose, never for a new app.
 */
const APPS = ['MALAFAT', 'MTHOOL', 'SONDOK'] as const;
const TOKENS = { MALAFAT: 'malafat-service-token-with-at-least-32-chars', MTHOOL: 'mthool-service-token-with-at-least-32-chars', SONDOK: 'sondok-service-token-with-at-least-32-chars' };

async function transcript(h: AccountantHarness, app: (typeof APPS)[number], partnerApps: boolean) {
  const out: Record<string, unknown> = {};
  const id = (await read(await h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))).id as string;
  const clean = (v: unknown) => JSON.parse(JSON.stringify(v ?? null).replaceAll(id, '<profile>').replace(/"requestId":"[^"]*"/g, '"requestId":"<id>"')) as unknown;
  const note = async (name: string, res: Response) => {
    const text = await res.text();
    out[name] = { status: res.status, etag: res.headers.get('etag'), body: clean(text ? JSON.parse(text) : null) };
  };
  const service = { 'x-service-token': TOKENS[app] };
  const entitlements = `/partner/v1/${app}/entitlements?profileId=${id}`;
  await note('not connected', await h.app.request(entitlements, { headers: service }));
  const key = await read(await h.app.request(`/admin/v1/organizations/${id}/api-keys`, json({ name: 'k', provider: app, scopes: ['integration:read', 'integration:write', 'entitlements:read', 'entitlements:grant'] }, ADMIN)));
  const auth = { authorization: `Bearer ${key.secret}` };
  const bound = await h.app.request('/v1/integration/bind', json({ provider: app, externalTenantId: `t-${id}`, displayName: 'Firm' }, { ...auth, ...idem() }));
  out['bind'] = bound.status;
  if (app === 'SONDOK' && !partnerApps) return out;
  await note('wrong token', await h.app.request(entitlements, { headers: { 'x-service-token': 'not-the-token' } }));
  await note('no key', await h.app.request(entitlements, { headers: service }));
  for (const k of ['hr.work_hours', 'pos.issuing', 'legal.case_management', 'docs.requests', 'docs.signatures']) await note(`key ${k}`, await h.app.request(`${entitlements}&key=${k}`, { headers: service }));
  await note('own API key', await h.app.request('/v1/entitlements', { headers: auth }));
  for (const k of ['hr.work_hours', 'docs.requests']) {
    await note(`switch on ${k} by key`, await h.app.request(`/v1/entitlements/${k}`, json({ sourceRef: 'a-1' }, { ...auth, ...idem() }, 'PUT')));
    await note(`switch on ${k} by token`, await h.app.request(`/partner/v1/${app}/profiles/${id}/entitlements/${k}`, json({ sourceRef: 'a-1' }, service, 'PUT')));
  }
  await note('after', await h.app.request(entitlements, { headers: service }));
  await note('events', await h.app.request(`/partner/v1/${app}/events`, { headers: service }));
  const integration = (await read(await h.app.request('/v1/integration', { headers: auth }))) as Loose;
  out['scopes'] = { required: integration.requiredScopes, optional: integration.optionalScopes, missing: integration.missingScopes };
  return out;
}

describe('the apps that were there before Makhzan answer as they did', () => {
  for (const partnerApps of [false, true])
    for (const entitlementsApi of [false, true])
      it.each(APPS)(`%s, PARTNER_APPS ${partnerApps ? 'on' : 'off'}, ENTITLEMENTS_API ${entitlementsApi ? 'on' : 'off'}`, async (app) => {
        const h = accountantHarness({ partnerApps, entitlementsApi, partnerServiceTokens: TOKENS });
        await expect(`${JSON.stringify(await transcript(h, app, partnerApps), null, 1)}\n`).toMatchFileSnapshot(`./__snapshots__/partner-golden/${app}-apps-${partnerApps ? 'on' : 'off'}-entitlements-${entitlementsApi ? 'on' : 'off'}.json`);
      });
});
