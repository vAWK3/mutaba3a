import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { Writable } from 'node:stream';
import { FakeTaxAuthority } from '../jurisdictions/il/tax-authority/__tests__/fake-client.js';
import { TokenBox } from '../jurisdictions/il/tax-authority/token-box.js';
import type { MalafatRole } from '../repositories/ports.js';
import { connectDelegated, delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { asPartnerFromMalafat, FIRM_ISSUER, setUpFromMalafat } from './helpers/malafat-issuing.js';
import { ADMIN, json, read, type Person } from './helpers/oauth-agent.js';

/**
 * MUT-726 (epic MUT-713, ADR-513 d5): a Malafat firm's invoicing setup is managed in Malafat. Reads say so; portal and
 * phone sessions change nothing; Malafat's Partner (delegated, with a step-up) sets only the invoicing items; branding
 * (address, contacts, letterhead, logo, signature, stamp) comes only from Malafat's brand pack.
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

describe('portal and phone sessions change nothing in a managed setup (MUT-726 AC2)', () => {
  it('every setup write from a Partner’s session is 409 MANAGED_IN_MALAFAT', async () => {
    const f = await managedFirm({ taxAuthority: true });
    const as = f.session();
    const issuer = await read(await f.h.app.request('/v1/issuer', { headers: as }));
    const ifMatch = { ...as, 'if-match': String(issuer.version) };
    await expectManaged(await f.h.app.request('/v1/issuer', json(FIRM_ISSUER, ifMatch, 'PUT')));
    await expectManaged(await f.h.app.request('/v1/issuer/defaults', json({ documentStyle: 'PROFESSIONAL', ink: 'BLACK', defaultLanguage: 'he', pricesIncludeVat: false }, ifMatch, 'PUT')));
    for (const path of ['/v1/issuer/logo', '/v1/issuer/signature', '/v1/issuer/stamp']) {
      await expectManaged(await f.h.app.request(path, { method: 'PUT', headers: { ...as, 'content-type': 'image/png' }, body: PNG }));
      await expectManaged(await f.h.app.request(path, { method: 'DELETE', headers: as }));
    }
    await expectManaged(await f.h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, as, 'PUT')));
    await expectManaged(await f.h.app.request('/v1/issuing/starting-numbers/TAX_INVOICE', json({ start: 100 }, as, 'PUT')));
    await expectManaged(await f.h.app.request('/v1/issuing/setup/intro-seen', { method: 'POST', headers: as }));
    await expectManaged(await f.h.app.request('/v1/issuing/tax-authority/connect', { method: 'POST', headers: as }));
    await expectManaged(await f.h.app.request('/v1/issuing/tax-authority', { method: 'DELETE', headers: as }));
  });
});

describe('Malafat’s Partner sets the invoicing items (MUT-726 AC3)', () => {
  it('saves the tax number, dealer type and registered name; a brand field sent changed is 422 FROM_BRAND_PACK; the change is counted', async () => {
    const f = await managedFirm();
    const issuer = await read(await f.h.app.request('/v1/issuer', { headers: f.session() }));
    const ok = await f.h.app.request('/v1/issuer', json({ ...FIRM_ISSUER, legalName: 'Sader & Co. Law Office', vatId: '777777715' }, { ...(await f.fromMalafat()), 'if-match': String(issuer.version) }, 'PUT'));
    expect(ok.status, await ok.clone().text()).toBe(200);
    const saved = await read(ok);
    expect(saved).toMatchObject({ legalName: 'Sader & Co. Law Office', vatId: '777777715', address: 'הרחוב הראשי 1, נצרת', managedBy: 'MALAFAT' });
    const brand = await f.h.app.request('/v1/issuer', json({ ...FIRM_ISSUER, address: 'Elsewhere 9' }, { ...(await f.fromMalafat()), 'if-match': String(saved.version) }, 'PUT'));
    expect(brand.status).toBe(422);
    expect(await read(brand)).toMatchObject({ error: { details: { field: 'address', reason: 'FROM_BRAND_PACK' } } });
    // Sent as it stands, a brand field is fine.
    expect((await f.h.app.request('/v1/issuer', json({ ...FIRM_ISSUER, address: 'הרחוב הראשי 1, נצרת' }, { ...(await f.fromMalafat()), 'if-match': String(saved.version) }, 'PUT'))).status).toBe(200);
    expect(f.log.events('issuing_setup_changed')).toContainEqual(expect.objectContaining({ managed_by: 'malafat', field: 'details' }));
  });

  it('sets the invoicing defaults (terms, bank details) but not the letterhead', async () => {
    const f = await managedFirm();
    const issuer = await read(await f.h.app.request('/v1/issuer', { headers: f.session() }));
    const base = { documentStyle: issuer.documentStyle, ink: issuer.ink, defaultLanguage: 'ar', pricesIncludeVat: true, paymentTermsDays: 30, bankDetails: 'Bank Hapoalim 12-345-678901' };
    const ok = await f.h.app.request('/v1/issuer/defaults', json(base, { ...(await f.fromMalafat()), 'if-match': String(issuer.version) }, 'PUT'));
    expect(ok.status, await ok.clone().text()).toBe(200);
    const saved = await read(ok);
    expect(saved).toMatchObject({ defaultLanguage: 'ar', paymentTermsDays: 30 });
    const style = await f.h.app.request('/v1/issuer/defaults', json({ ...base, documentStyle: issuer.documentStyle === 'MODERN' ? 'PROFESSIONAL' : 'MODERN' }, { ...(await f.fromMalafat()), 'if-match': String(saved.version) }, 'PUT'));
    expect(style.status).toBe(422);
    expect(await read(style)).toMatchObject({ error: { details: { field: 'documentStyle', reason: 'FROM_BRAND_PACK' } } });
  });

  it('answers the numbering and starting numbers; the logo, signature and stamp are refused on this door too', async () => {
    const f = await managedFirm();
    expect((await f.h.app.request('/v1/issuing/starting-numbers/TAX_INVOICE', json({ start: 100 }, await f.fromMalafat(), 'PUT'))).status).toBe(200);
    expect(f.log.events('issuing_setup_changed')).toContainEqual(expect.objectContaining({ field: 'starting_numbers' }));
    await expectManaged(await f.h.app.request('/v1/issuer/logo', { method: 'PUT', headers: { ...(await f.fromMalafat()), 'content-type': 'image/png' }, body: PNG }));
  });

  it('needs the step-up (MUT-1738) on every setup write', async () => {
    const f = await managedFirm();
    const res = await f.h.app.request('/v1/issuing/starting-numbers/TAX_INVOICE', json({ start: 100 }, f.conn.headers(), 'PUT'));
    expect(res.status).toBe(403);
    expect(await read(res)).toMatchObject({ error: { details: { reason: 'TWO_STEP_REQUIRED' } } });
  });

  it.each<MalafatRole>(['BOOKKEEPER', 'OFFICE_ADMIN'])('a delegated %s is 403 ROLE', async (role) => {
    const f = await managedFirm();
    const other = await lawyer(f.h, f.firm, role);
    const conn = await connectDelegated(f.h, other, f.firm);
    const { stepUpFor } = await import('./helpers/malafat-issuing.js');
    const res = await f.h.app.request('/v1/issuing/starting-numbers/TAX_INVOICE', json({ start: 100 }, { ...conn.headers(), 'x-malafat-step-up': await stepUpFor(f.h, f.firm, other, f.key) }, 'PUT'));
    expect(res.status).toBe(403);
    expect(await read(res)).toMatchObject({ error: { details: { reason: 'ROLE' } } });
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
