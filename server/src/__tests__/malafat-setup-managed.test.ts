import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { Writable } from 'node:stream';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import type { MalafatRole } from '../repositories/ports.js';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { asPartnerFromMalafat, FIRM_ISSUER, seedBrandPack, setUpFromMalafat } from './helpers/malafat-issuing.js';
import { ADMIN, json, read, type Person } from './helpers/oauth-agent.js';

/**
 * MUT-726 (epic MUT-713, ADR-513 d5): a Malafat firm's invoicing setup is managed in Malafat. Reads say so; Malafat's
 * Partner (delegated, with a step-up) sets the invoicing items. MUT-1883 (ADR-542) flips the branding (address, contacts,
 * letterhead, logo, signature, stamp): a Partner's portal or phone session sets it, Malafat's token no longer does
 * (422 BRANDING_IN_MTB3A), and while an old brand pack is kept a portal branding write waits (409 BRAND_IMPORT_PENDING).
 */

const PNG = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

function recordingLogger() {
  const lines: Array<Record<string, unknown>> = [];
  const stream = new Writable({ write(chunk, _enc, done) { for (const line of String(chunk).split('\n').filter(Boolean)) lines.push(JSON.parse(line)); done(); } });
  return { logger: pino({ level: 'info' }, stream), events: (name: string) => lines.filter((l) => l.event === name) };
}

async function managedFirm(options: { taxAuthority?: boolean } = {}) {
  const log = recordingLogger();
  const taxAuthority = options.taxAuthority ? { taxAuthority: { client: new FakeTaxAuthority(), box: new TokenBox('route-test-secret-with-at-least-32-characters'), stateSecret: 'state-secret-for-tests', accountingSoftwareNumber: 987654321 } } : {};
  const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true, ...taxAuthority }, logger: log.logger });
  const firm = await malafatFirm(h);
  const partner = await lawyer(h, firm, 'PARTNER');
  const { conn, key } = await setUpFromMalafat(h, firm, partner);
  const fromMalafat = () => asPartnerFromMalafat(h, firm, partner, conn, key);
  const session = (p: Person = partner) => ({ ...p.cookie, 'x-mutaba3a-profile': firm.organizationId });
  return { h, firm, partner, conn, key, fromMalafat, session, log };
}

async function expectManaged(res: Response) {
  expect(res.status, await res.clone().text()).toBe(409);
  expect(await read(res)).toMatchObject({ error: { code: 'CONFLICT', details: { reason: 'MANAGED_IN_MALAFAT' } } });
}

describe('reads say the setup is managed in Malafat (MUT-726 AC1)', () => {
  it('GET /v1/issuer (with each field’s source), /v1/issuing/setup and /v1/issuing/settings carry managedBy', async () => {
    const f = await managedFirm();
    const issuer = await read(await f.h.app.request('/v1/issuer', { headers: f.session() }));
    expect(issuer).toMatchObject({ managedBy: 'MALAFAT', sources: { address: 'brand', vatId: 'invoicing', legalName: 'invoicing', documentStyle: 'brand', bankDetails: 'invoicing' } });
    expect(await read(await f.h.app.request('/v1/issuing/setup', { headers: f.session() }))).toMatchObject({ managedBy: 'MALAFAT', canIssue: true });
    expect(await read(await f.h.app.request('/v1/issuing/settings', { headers: f.session() }))).toMatchObject({ managedBy: 'MALAFAT' });
  });

  it('GET /v1/issuing/tax-authority carries it too', async () => {
    const f = await managedFirm({ taxAuthority: true });
    expect(await read(await f.h.app.request('/v1/issuing/tax-authority', { headers: f.session() }))).toMatchObject({ managedBy: 'MALAFAT' });
  });
});

async function expectRefused(res: Response, status: number, details: Record<string, unknown>) {
  expect(res.status, await res.clone().text()).toBe(status);
  expect(await read(res)).toMatchObject({ error: { details } });
}

describe('portal and phone sessions change no invoicing item in a managed setup (MUT-726 AC2)', () => {
  it('the numbering, starting numbers, intro and Tax Authority are 409 MANAGED_IN_MALAFAT from a Partner’s session', async () => {
    const f = await managedFirm({ taxAuthority: true });
    const as = f.session();
    await expectManaged(await f.h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, as, 'PUT')));
    await expectManaged(await f.h.app.request('/v1/issuing/starting-numbers/TAX_INVOICE', json({ start: 100 }, as, 'PUT')));
    await expectManaged(await f.h.app.request('/v1/issuing/setup/intro-seen', { method: 'POST', headers: as }));
    await expectManaged(await f.h.app.request('/v1/issuing/tax-authority/connect', { method: 'POST', headers: as }));
    await expectManaged(await f.h.app.request('/v1/issuing/tax-authority', { method: 'DELETE', headers: as }));
  });

  it('an invoicing item sent changed on the details or the defaults is 409 MANAGED_IN_MALAFAT naming it', async () => {
    const f = await managedFirm();
    const issuer = await read(await f.h.app.request('/v1/issuer', { headers: f.session() }));
    const ifMatch = { ...f.session(), 'if-match': String(issuer.version) };
    await expectRefused(await f.h.app.request('/v1/issuer', json({ ...FIRM_ISSUER, vatId: '777777715' }, ifMatch, 'PUT')), 409, { reason: 'MANAGED_IN_MALAFAT', field: 'vatId' });
    const defaults = { documentStyle: issuer.documentStyle, ink: issuer.ink, defaultLanguage: issuer.defaultLanguage, pricesIncludeVat: issuer.pricesIncludeVat };
    await expectRefused(await f.h.app.request('/v1/issuer/defaults', json({ ...defaults, bankDetails: 'Bank Hapoalim 12-345-678901' }, ifMatch, 'PUT')), 409, { reason: 'MANAGED_IN_MALAFAT', field: 'bankDetails' });
  });
});

describe('a Partner’s session edits the branding (MUT-1883 AC4)', () => {
  it('sets the contacts, the letterhead and the images; partner apps are told each time', async () => {
    const f = await managedFirm();
    const versionOf = () => f.h.store.partnerEvents.businessIdentityVersion(f.firm.organizationId);
    const start = await versionOf();
    const issuer = await read(await f.h.app.request('/v1/issuer', { headers: f.session() }));
    const saved = await read(await f.h.app.request('/v1/issuer', json({ ...FIRM_ISSUER, address: 'Main St 1', city: 'Nazareth', phone: '049999999', website: 'https://sader.law' }, { ...f.session(), 'if-match': String(issuer.version) }, 'PUT')));
    expect(saved).toMatchObject({ phone: '049999999', email: null, managedBy: 'MALAFAT' });
    expect(await versionOf()).toBe(start + 1);
    const defaults = await f.h.app.request('/v1/issuer/defaults', json({ documentStyle: 'MODERN', ink: 'BLACK', defaultLanguage: saved.defaultLanguage, pricesIncludeVat: saved.pricesIncludeVat, footerNote: 'Thank you.', signerName: 'Basel Sader' }, { ...f.session(), 'if-match': String(saved.version) }, 'PUT'));
    expect(defaults.status, await defaults.clone().text()).toBe(200);
    expect(await read(defaults)).toMatchObject({ documentStyle: 'MODERN', footerNote: 'Thank you.', signerName: 'Basel Sader' });
    expect(await versionOf()).toBe(start + 2);
    for (const path of ['/v1/issuer/logo', '/v1/issuer/signature', '/v1/issuer/stamp']) {
      expect((await f.h.app.request(path, { method: 'PUT', headers: { ...f.session(), 'content-type': 'image/png' }, body: PNG })).status).toBe(204);
    }
    expect((await f.h.app.request('/v1/issuer/stamp', { method: 'DELETE', headers: f.session() })).status).toBe(204);
    expect(await versionOf()).toBe(start + 6);
    expect(await read(await f.h.app.request('/v1/issuing/setup', { headers: f.session() }))).toMatchObject({ hasLogo: true, hasSignature: true, hasStamp: false });
  });

  it.each<MalafatRole>(['BOOKKEEPER'])('a %s’s session is 403 on the branding', async (role) => {
    const f = await managedFirm();
    const other = await lawyer(f.h, f.firm, role);
    const issuer = await read(await f.h.app.request('/v1/issuer', { headers: f.session(other) }));
    const res = await f.h.app.request('/v1/issuer', json({ ...FIRM_ISSUER, phone: '049999999' }, { ...f.session(other), 'if-match': String(issuer.version) }, 'PUT'));
    expect(res.status).toBe(403);
    expect((await f.h.app.request('/v1/issuer/logo', { method: 'PUT', headers: { ...f.session(other), 'content-type': 'image/png' }, body: PNG })).status).toBe(403);
  });

  it('while an old brand pack is kept, a branding write is 409 BRAND_IMPORT_PENDING and the pack still prints', async () => {
    const f = await managedFirm();
    seedBrandPack(f.h, f.firm);
    const issuer = await read(await f.h.app.request('/v1/issuer', { headers: f.session() }));
    expect(issuer).toMatchObject({ email: 'office@sader.law', documentStyle: 'MODERN' });
    await expectRefused(await f.h.app.request('/v1/issuer', json({ ...FIRM_ISSUER, phone: '049999999' }, { ...f.session(), 'if-match': String(issuer.version) }, 'PUT')), 409, { reason: 'BRAND_IMPORT_PENDING' });
    await expectRefused(await f.h.app.request('/v1/issuer/logo', { method: 'PUT', headers: { ...f.session(), 'content-type': 'image/png' }, body: PNG }), 409, { reason: 'BRAND_IMPORT_PENDING', field: 'logo' });
  });
});

describe('Tax Authority connect from Malafat returns to Malafat (MUT-726 AC5)', () => {
  it('returnTo must be on an origin the operator allowed; the callback goes back there', async () => {
    const f = await managedFirm({ taxAuthority: true });
    const refused = await f.h.app.request('/v1/issuing/tax-authority/connect', json({ returnTo: 'https://office.malafat.app/admin/settings/invoicing' }, await f.fromMalafat()));
    expect(refused.status, await refused.clone().text()).toBe(422);
    expect(await read(refused)).toMatchObject({ error: { details: { field: 'returnTo', reason: 'RETURN_TO_NOT_ALLOWED' } } });
    const set = await f.h.app.request(`/admin/v1/organizations/${f.firm.organizationId}/malafat-delegation`, json({ enabled: true, returnHosts: ['https://office.malafat.app'] }, ADMIN));
    expect(set.status, await set.clone().text()).toBe(200);
    expect(await read(set)).toMatchObject({ returnHosts: ['https://office.malafat.app'] });
    const conn = await connectDelegated(f.h, f.partner, f.firm);
    const started = await f.h.app.request('/v1/issuing/tax-authority/connect', json({ returnTo: 'https://office.malafat.app/admin/settings/invoicing?tab=tax' }, await asPartnerFromMalafat(f.h, f.firm, f.partner, conn, f.key)));
    expect(started.status, await started.clone().text()).toBe(200);
    const state = new URL((await read(started)).authorizeUrl).searchParams.get('state')!;
    const back = await f.h.app.request(`/v1/issuing/tax-authority/callback?code=good-code&state=${encodeURIComponent(state)}`);
    expect(back.status).toBe(302);
    const location = new URL(back.headers.get('location')!);
    expect(location.origin + location.pathname).toBe('https://office.malafat.app/admin/settings/invoicing');
    expect(location.searchParams.get('tab')).toBe('tax');
    expect(location.searchParams.get('taxAuthority')).toMatch(/connected|plan/);
  });
});
