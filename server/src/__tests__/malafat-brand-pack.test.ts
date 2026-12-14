import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { Writable } from 'node:stream';
import { delegatedHarness, lawyer, malafatFirm, type DelegatedHarness, type MalafatFirm } from './helpers/delegated.js';
import { asPartnerFromMalafat, brandPack, MALAFAT_LINKS, pushBrand, setUpFromMalafat } from './helpers/malafat-issuing.js';
import { ADMIN, json, read, type Person } from './helpers/oauth-agent.js';
import { profileIdVault } from '../pii/sealed-id.js';

/**
 * MUT-1740 (epic MUT-713, ADR-513 d5): a Malafat firm's documents read the branding Malafat already holds. Malafat
 * pushes its brand pack; MTB3A keeps the copy, prints it from the next document, and names anything missing with a
 * link to the exact Malafat field (for a Partner).
 */

let n = 0;
const idem = () => ({ 'idempotency-key': `key-${++n}-${Math.random().toString(36).slice(2, 10)}` });
const PNG_A = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const image = (bytes: Buffer) => ({ png: bytes.toString('base64'), sha256: createHash('sha256').update(bytes).digest('hex') });

function recordingLogger() {
  const lines: Array<Record<string, unknown>> = [];
  const stream = new Writable({ write(chunk, _enc, done) { for (const line of String(chunk).split('\n').filter(Boolean)) lines.push(JSON.parse(line)); done(); } });
  return { logger: pino({ level: 'info' }, stream), events: (name: string) => lines.filter((l) => l.event === name) };
}

async function firm(options: { registeredName?: string } = {}) {
  const log = recordingLogger();
  const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true }, logger: log.logger });
  const f = await malafatFirm(h);
  const partner = await lawyer(h, f, 'PARTNER');
  const { conn, key } = await setUpFromMalafat(h, f, partner, { vatId: '123456782', dealerType: 'COMPANY', legalName: options.registeredName ?? '' });
  const orgKey = { authorization: `Bearer ${f.orgKey}` };
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Haddad', externalReference: { provider: 'MALAFAT', externalId: `c-${++n}` } }, { ...orgKey, ...idem() })));
  const project = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Haddad v. State', currency: 'ILS', externalReference: { provider: 'MALAFAT', externalId: `m-${++n}` } }, { ...orgKey, ...idem() })));
  const session = (p: Person = partner) => ({ ...p.cookie, 'x-mutaba3a-profile': f.organizationId });
  return { h, f, partner, conn, key, customer, project, session, log, today: h.now().toISOString().slice(0, 10) };
}
type Ctx = Awaited<ReturnType<typeof firm>>;

const issue = (ctx: Ctx, language: 'ar' | 'he' | 'en', headers = ctx.session()) =>
  ctx.h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: ctx.today, currency: 'ILS', language, customerId: ctx.customer.id, projectId: ctx.project.id, pricesIncludeVat: true, lines: [{ description: 'Consultation', kind: 'SERVICE', quantity: '1', unitPrice: '100.00', pricesIncludeVat: true }] }, { ...headers, ...idem() }));

const audits = (h: DelegatedHarness, f: MalafatFirm) => h.store.audit.listByOrganization(f.organizationId, 200).then((rows) => rows.filter((r) => r.action === 'issuer.brand_synced_from_malafat'));

describe('PUT /v1/integration/brand-pack (MUT-1740 AC1, AC2, AC6)', () => {
  it('the first push fills the firm’s branding; the next document prints it; audit and event', async () => {
    const ctx = await firm();
    const issuer = await read(await ctx.h.app.request('/v1/issuer', { headers: ctx.session() }));
    expect(issuer).toMatchObject({ address: 'הרחוב הראשי 1, נצרת', phone: '0501234567', email: 'office@sader.law', documentStyle: 'MODERN', footerNote: 'Thank you.' });
    const rows = await audits(ctx.h, ctx.f);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorType: 'API_KEY', metadata: { version: '2026-10-25T08:00:00.000Z', fields: expect.arrayContaining(['firmName', 'address', 'locales', 'documentStyle']) } });
    expect(ctx.log.events('firm_brand_synced')).toEqual([expect.objectContaining({ field_count: expect.any(Number), images_changed: false })]);
  });

  it('ignores a push that is not newer (200 applied false)', async () => {
    const ctx = await firm();
    const res = await pushBrand(ctx.h, ctx.f, brandPack({ address: 'Old address', version: '2026-10-01T00:00:00.000Z' }));
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ applied: false, fields: [] });
    expect((await read(await ctx.h.app.request('/v1/issuer', { headers: ctx.session() }))).phone).toBe('0501234567');
  });

  it('keeps an image once: the same sha256 again changes nothing; a bad image is 422 naming its field', async () => {
    const ctx = await firm();
    const first = await read(await pushBrand(ctx.h, ctx.f, brandPack({ version: '2026-10-26T00:00:00.000Z', logo: image(PNG_A) })));
    expect(first.fields).toEqual(['logo']);
    const again = await read(await pushBrand(ctx.h, ctx.f, brandPack({ version: '2026-10-27T00:00:00.000Z', logo: image(PNG_A) })));
    expect(again).toEqual({ applied: true, fields: [] });
    const notImage = await pushBrand(ctx.h, ctx.f, brandPack({ version: '2026-10-28T00:00:00.000Z', stamp: image(Buffer.from('not an image at all')) }));
    expect(notImage.status).toBe(422);
    expect(await read(notImage)).toMatchObject({ error: { details: { field: 'stamp', reason: 'NOT_AN_IMAGE' } } });
    const big = Buffer.concat([PNG_A, Buffer.alloc(300 * 1024)]);
    const tooBig = await pushBrand(ctx.h, ctx.f, brandPack({ version: '2026-10-28T00:00:00.000Z', logo: image(big) }));
    expect(tooBig.status).toBe(422);
    expect(await read(tooBig)).toMatchObject({ error: { details: { field: 'logo', reason: 'IMAGE_TOO_LARGE' } } });
  });

  it('a key without firm:write is 403', async () => {
    const ctx = await firm();
    const keyRes = await ctx.h.app.request(`/admin/v1/organizations/${ctx.f.organizationId}/api-keys`, json({ name: 'Old Malafat key', scopes: ['integration:read', 'integration:write'] }, ADMIN));
    const narrow = (await read(keyRes)).secret as string;
    expect((await pushBrand(ctx.h, ctx.f, brandPack({ version: '2026-10-29T00:00:00.000Z' }), narrow)).status).toBe(403);
    const status = await read(await ctx.h.app.request('/v1/integration', { headers: { authorization: `Bearer ${narrow}` } }));
    expect(status.optionalScopes).toContain('firm:write');
    expect(status.missingOptionalScopes).toContain('firm:write');
  });
});

describe('documents print the brand pack in their language (MUT-1740 AC3, AC4)', () => {
  it('an Arabic and a Hebrew document each print the firm’s name and address in their language', async () => {
    const ctx = await firm();
    const ar = await read(await issue(ctx, 'ar'));
    expect(ar.issuer).toMatchObject({ legalName: 'مكتب صادر للمحاماة', address: 'الشارع الرئيسي 1، الناصرة' });
    const he = await read(await issue(ctx, 'he'));
    expect(he.issuer).toMatchObject({ legalName: 'משרד עורכי דין סאדר', address: 'הרחוב הראשי 1, נצרת' });
    const en = await read(await issue(ctx, 'en'));
    expect(en.issuer).toMatchObject({ legalName: 'Sader Law Office', address: 'Main St 1, Nazareth' });
  });

  it('the registered name, when Malafat’s invoicing section fills it, wins in every language', async () => {
    const ctx = await firm({ registeredName: 'Sader Legal Services Ltd.' });
    expect((await read(await issue(ctx, 'ar'))).issuer).toMatchObject({ legalName: 'Sader Legal Services Ltd.', address: 'الشارع الرئيسي 1، الناصرة' });
  });

  it('a document issued before a push keeps its branding; the next one shows the new', async () => {
    const ctx = await firm();
    const before = await read(await issue(ctx, 'en'));
    expect((await pushBrand(ctx.h, ctx.f, brandPack({ version: '2026-10-26T00:00:00.000Z', address: 'New Tower 5, Haifa' }))).status).toBe(200);
    const after = await read(await issue(ctx, 'en'));
    expect(after.issuer).toMatchObject({ address: 'New Tower 5, Haifa' });
    expect((await read(await ctx.h.app.request(`/v1/issued-documents/${before.id}`, { headers: ctx.session() }))).issuer).toMatchObject({ address: 'Main St 1, Nazareth' });
  });
});

describe('missing items link back to Malafat (MUT-1740 AC5)', () => {
  it('names the Hebrew address when only it is missing, with its Malafat link for a Partner; the issue is refused with the same list', async () => {
    const ctx = await firm();
    await pushBrand(ctx.h, ctx.f, brandPack({ version: '2026-10-26T00:00:00.000Z', address: null, locales: { ar: { firmName: 'مكتب صادر للمحاماة', address: 'الشارع الرئيسي 1، الناصرة' }, he: { firmName: 'משרד עורכי דין סאדר' } } }));
    const portalPage = 'http://localhost/p/x/you/invoicing';
    const setup = await read(await ctx.h.app.request(`/v1/issuing/setup?language=he&returnTo=${encodeURIComponent(portalPage)}`, { headers: ctx.session() }));
    expect(setup).toMatchObject({ canIssue: false, missing: ['DETAILS'], managedBy: 'MALAFAT' });
    expect(setup.missingItems).toEqual([{ item: 'address', source: 'brand', required: true, fixUrl: expect.stringContaining('https://sader.malafat.app/admin/settings/firm-branding?tab=identity&focus=address') }]);
    expect(new URL(setup.missingItems[0].fixUrl).searchParams.get('returnTo')).toBe(portalPage);
    // In Arabic nothing is missing.
    expect(await read(await ctx.h.app.request('/v1/issuing/setup?language=ar', { headers: ctx.session() }))).toMatchObject({ canIssue: true, missingItems: [] });
    const refused = await issue(ctx, 'he');
    expect(refused.status).toBe(409);
    expect(await read(refused)).toMatchObject({ error: { details: { reason: 'ISSUING_SETUP_INCOMPLETE', missingItems: [expect.objectContaining({ item: 'address', fixUrl: expect.any(String) })] } } });
    expect((await issue(ctx, 'ar')).status).toBe(201);
  });

  it('a Bookkeeper gets the list without links; a returnTo off this portal is dropped', async () => {
    const ctx = await firm();
    await pushBrand(ctx.h, ctx.f, brandPack({ version: '2026-10-26T00:00:00.000Z', address: null, locales: {} }));
    const bookkeeper = await lawyer(ctx.h, ctx.f, 'BOOKKEEPER');
    const items = (await read(await ctx.h.app.request('/v1/issuing/setup?language=en', { headers: ctx.session(bookkeeper) }))).missingItems;
    expect(items).toEqual([{ item: 'address', source: 'brand', required: true }]);
    const evil = (await read(await ctx.h.app.request(`/v1/issuing/setup?language=en&returnTo=${encodeURIComponent('https://evil.example/x')}`, { headers: ctx.session() }))).missingItems;
    expect(new URL(evil[0].fixUrl).searchParams.get('returnTo')).toBeNull();
  });

  it('a footer too long is not printed and is named, without stopping issuing', async () => {
    const ctx = await firm();
    await pushBrand(ctx.h, ctx.f, brandPack({ version: '2026-10-26T00:00:00.000Z', disclaimer: 'x'.repeat(301) }));
    const setup = await read(await ctx.h.app.request('/v1/issuing/setup?language=en', { headers: ctx.session() }));
    expect(setup).toMatchObject({ canIssue: true, missingItems: [expect.objectContaining({ item: 'footer', required: false })] });
  });

  it('the delegated Partner may leave the registered name empty; a session never edits (MUT-726)', async () => {
    const ctx = await firm();
    const issuer = await read(await ctx.h.app.request('/v1/issuer', { headers: ctx.session() }));
    const res = await ctx.h.app.request('/v1/issuer', json({ vatId: '123456782', dealerType: 'COMPANY' }, { ...(await asPartnerFromMalafat(ctx.h, ctx.f, ctx.partner, ctx.conn, ctx.key)), 'if-match': String(issuer.version) }, 'PUT'));
    expect(res.status, await res.clone().text()).toBe(200);
    expect(MALAFAT_LINKS.brand).toContain('{field}');
  });
});

/**
 * MUT-1970 (ADR-557, with ONE_BUSINESS_IDENTITY): the overlay ends for the identity. A managed firm's documents print
 * the legal name and address from Business details (the issuer copy), never the brand pack's; contacts, footer, style
 * and images stay the brand's. Off, everything above is unchanged.
 */
describe('one business identity: the brand pack no longer prints the address or the legal identity (MUT-1970)', () => {
  const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', 'session-pepper-with-at-least-32-chars!!');
  async function oneIdentityFirm() {
    const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true, oneBusinessIdentity: true, clientIdentity: { vault: VAULT } } });
    const f = await malafatFirm(h);
    const partner = await lawyer(h, f, 'PARTNER');
    const { conn, key } = await setUpFromMalafat(h, f, partner, { vatId: '515251312', dealerType: 'COMPANY', legalName: 'Sader Law Ltd' });
    const session = { ...partner.cookie, 'x-mutaba3a-profile': f.organizationId };
    return { h, f, partner, conn, key, session };
  }

  it('without an address in Business details the pack’s address does not count: the address is missing', async () => {
    const ctx = await oneIdentityFirm();
    const issuer = await read(await ctx.h.app.request('/v1/issuer', { headers: ctx.session }));
    expect(issuer).toMatchObject({ legalName: 'Sader Law Ltd', address: null, phone: '0501234567', documentStyle: 'MODERN' });
    const setup = await read(await ctx.h.app.request('/v1/issuing/setup?language=he', { headers: ctx.session }));
    expect(setup.missingItems).toEqual([expect.objectContaining({ item: 'address', required: true })]);
  });

  it('the address and name come from Business details (written through MTB3A); contacts and style stay the brand’s', async () => {
    const ctx = await oneIdentityFirm();
    const identity = await read(await ctx.h.app.request(`/partner/v1/MALAFAT/profiles/${ctx.f.organizationId}/business-identity`, { headers: { authorization: `Bearer ${ctx.f.orgKey}` } }));
    const res = await ctx.h.app.request(
      `/partner/v1/MALAFAT/profiles/${ctx.f.organizationId}/business-identity`,
      json({ address: { line1: 'Harbour Rd 9', city: 'Haifa', country: 'IL' } }, { authorization: `Bearer ${ctx.conn.access_token}`, 'if-match': String(identity.version), 'x-malafat-step-up': (await asPartnerFromMalafat(ctx.h, ctx.f, ctx.partner, ctx.conn, ctx.key))['x-malafat-step-up']! }, 'PATCH'),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    for (const language of ['he', 'ar', 'en']) {
      const shown = await read(await ctx.h.app.request(`/v1/issuing/setup?language=${language}`, { headers: ctx.session }));
      expect(shown.missingItems).toEqual([]);
    }
    expect(await read(await ctx.h.app.request('/v1/issuer', { headers: ctx.session }))).toMatchObject({ legalName: 'Sader Law Ltd', address: 'Harbour Rd 9', city: 'Haifa', phone: '0501234567', email: 'office@sader.law', website: 'https://sader.law', documentStyle: 'MODERN', footerNote: 'Thank you.' });
  });
});
