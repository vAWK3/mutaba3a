import { describe, expect, it } from 'vitest';
import { delegatedHarness, lawyer, malafatFirm, type MalafatFirm } from './helpers/delegated.js';
import { brandFromPortal, MALAFAT_LINKS, pushBrand, seedBrandPack, setUpFromMalafat } from './helpers/malafat-issuing.js';
import { ADMIN, json, ORIGIN, read, type Person } from './helpers/oauth-agent.js';
import { profileIdVault } from '../pii/sealed-id.js';

/**
 * MUT-1740 (epic MUT-713, ADR-513 d5) as MUT-1883 (ADR-542) leaves it: Malafat no longer pushes a brand pack (410
 * BRAND_PACK_RETIRED, `firm:write` gone). A pack already kept still prints until the import script moves it into the
 * profile and deletes it; then the firm prints its own branding. A missing branding item links to MTB3A's page for every
 * role; Malafat's invoicing items keep Malafat's link for a Partner.
 */

let n = 0;
const idem = () => ({ 'idempotency-key': `key-${++n}-${Math.random().toString(36).slice(2, 10)}` });

async function firm(options: { registeredName?: string; brand?: Record<string, unknown> | null } = {}) {
  const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true } });
  const f = await malafatFirm(h);
  const partner = await lawyer(h, f, 'PARTNER');
  const { conn, key } = await setUpFromMalafat(h, f, partner, { vatId: '123456782', dealerType: 'COMPANY', legalName: options.registeredName ?? '' }, options.brand === undefined ? { address: 'Main St 1', city: 'Nazareth', phone: '0501234567' } : options.brand);
  const orgKey = { authorization: `Bearer ${f.orgKey}` };
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Haddad', externalReference: { provider: 'MALAFAT', externalId: `c-${++n}` } }, { ...orgKey, ...idem() })));
  const project = await read(await h.app.request('/v1/projects', json({ customerId: customer.id, name: 'Haddad v. State', currency: 'ILS', externalReference: { provider: 'MALAFAT', externalId: `m-${++n}` } }, { ...orgKey, ...idem() })));
  const session = (p: Person = partner) => ({ ...p.cookie, 'x-mutaba3a-profile': f.organizationId });
  return { h, f, partner, conn, key, customer, project, session, today: h.now().toISOString().slice(0, 10) };
}
type Ctx = Awaited<ReturnType<typeof firm>>;

const issue = (ctx: Ctx, language: 'ar' | 'he' | 'en', headers = ctx.session()) =>
  ctx.h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE', documentDate: ctx.today, currency: 'ILS', language, customerId: ctx.customer.id, projectId: ctx.project.id, pricesIncludeVat: true, lines: [{ description: 'Consultation', kind: 'SERVICE', quantity: '1', unitPrice: '100.00', pricesIncludeVat: true }] }, { ...headers, ...idem() }));

const page = (f: MalafatFirm, rest: string) => `${ORIGIN}/p/${f.organizationId}/profiles/${f.organizationId}/${rest}`;
const setupOf = async (ctx: Ctx, query = 'language=en', headers = ctx.session()) => read(await ctx.h.app.request(`/v1/issuing/setup?${query}`, { headers }));

describe('the brand-pack push is retired (MUT-1883 AC1)', () => {
  it('any push is 410 GONE BRAND_PACK_RETIRED, with the firm’s key or a narrow one, and changes nothing', async () => {
    const ctx = await firm();
    const before = await read(await ctx.h.app.request('/v1/issuer', { headers: ctx.session() }));
    const res = await pushBrand(ctx.h, ctx.f);
    expect(res.status).toBe(410);
    expect(await read(res)).toMatchObject({ error: { code: 'GONE', details: { reason: 'BRAND_PACK_RETIRED' } } });
    const narrow = (await read(await ctx.h.app.request(`/admin/v1/organizations/${ctx.f.organizationId}/api-keys`, json({ name: 'Old Malafat key', scopes: ['integration:read'] }, ADMIN)))).secret as string;
    expect((await pushBrand(ctx.h, ctx.f, narrow)).status).toBe(410);
    expect(await ctx.h.store.brandPacks.get(ctx.f.organizationId)).toBeNull();
    expect(await read(await ctx.h.app.request('/v1/issuer', { headers: ctx.session() }))).toMatchObject({ phone: before.phone, version: before.version });
  });

  it('a key asking for firm:write is refused; the integration no longer reports it', async () => {
    const ctx = await firm();
    const refused = await ctx.h.app.request(`/admin/v1/organizations/${ctx.f.organizationId}/api-keys`, json({ name: 'Malafat', scopes: ['integration:read', 'firm:write'] }, ADMIN));
    expect([400, 422]).toContain(refused.status);
    const status = await read(await ctx.h.app.request('/v1/integration', { headers: { authorization: `Bearer ${ctx.f.orgKey}` } }));
    expect(status.optionalScopes).not.toContain('firm:write');
  });
});

describe('a kept pack prints until it is imported (MUT-1740 AC3, AC4; MUT-1883)', () => {
  it('an Arabic and a Hebrew document each print the firm’s name and address in their language', async () => {
    const ctx = await firm();
    seedBrandPack(ctx.h, ctx.f);
    const ar = await read(await issue(ctx, 'ar'));
    expect(ar.issuer).toMatchObject({ legalName: 'مكتب صادر للمحاماة', address: 'الشارع الرئيسي 1، الناصرة', email: 'office@sader.law' });
    const he = await read(await issue(ctx, 'he'));
    expect(he.issuer).toMatchObject({ legalName: 'משרד עורכי דין סאדר', address: 'הרחוב הראשי 1, נצרת' });
    const en = await read(await issue(ctx, 'en'));
    expect(en.issuer).toMatchObject({ legalName: 'Sader Law Office', address: 'Main St 1, Nazareth' });
  });

  it('the registered name, when Malafat’s invoicing section fills it, wins in every language', async () => {
    const ctx = await firm({ registeredName: 'Sader Legal Services Ltd.' });
    seedBrandPack(ctx.h, ctx.f);
    expect((await read(await issue(ctx, 'ar'))).issuer).toMatchObject({ legalName: 'Sader Legal Services Ltd.', address: 'الشارع الرئيسي 1، الناصرة' });
  });

  it('once the pack is removed the firm prints its own details; a document issued before keeps the pack’s', async () => {
    const ctx = await firm({ registeredName: 'Sader Legal Services Ltd.' });
    seedBrandPack(ctx.h, ctx.f);
    const before = await read(await issue(ctx, 'en'));
    expect(await ctx.h.store.brandPacks.remove(ctx.f.organizationId)).toBe(true);
    const after = await read(await issue(ctx, 'en'));
    expect(after.issuer).toMatchObject({ address: 'Main St 1', phone: '0501234567', email: null });
    expect((await read(await ctx.h.app.request(`/v1/issued-documents/${before.id}`, { headers: ctx.session() }))).issuer).toMatchObject({ address: 'Main St 1, Nazareth', email: 'office@sader.law' });
  });
});

describe('missing items say where they are fixed (MUT-1883 AC2, D4)', () => {
  it('a firm with no phone, email or website lacks `contact`: issuing is refused and the item links to the brand editor', async () => {
    const ctx = await firm({ registeredName: 'Sader Law Office', brand: { address: 'Main St 1', city: 'Nazareth' } });
    const setup = await setupOf(ctx);
    expect(setup).toMatchObject({ canIssue: false, missing: ['DETAILS'], managedBy: 'MALAFAT' });
    expect(setup.missingItems).toEqual([{ item: 'contact', source: 'brand', required: true, fixIn: 'MTB3A', fixUrl: page(ctx.f, 'brand?tab=identity') }]);
    const refused = await issue(ctx, 'en');
    expect(refused.status).toBe(409);
    expect(await read(refused)).toMatchObject({ error: { details: { reason: 'ISSUING_SETUP_INCOMPLETE', missingItems: [expect.objectContaining({ item: 'contact', fixIn: 'MTB3A' })] } } });
    await brandFromPortal(ctx.h, ctx.f, ctx.partner, { address: 'Main St 1', city: 'Nazareth', website: 'https://sader.law' });
    // MUT-1617's rule for every profile: a website alone is no contact.
    expect((await setupOf(ctx)).missingItems.map((i: { item: string }) => i.item)).toEqual(['contact']);
    await brandFromPortal(ctx.h, ctx.f, ctx.partner, { address: 'Main St 1', city: 'Nazareth', email: 'office@sader.law' });
    expect(await setupOf(ctx)).toMatchObject({ canIssue: true, missingItems: [] });
    expect((await issue(ctx, 'en')).status).toBe(201);
  });

  it('a missing address links to Business details in MTB3A, for a Bookkeeper too', async () => {
    const ctx = await firm({ registeredName: 'Sader Law Office', brand: { phone: '0501234567' } });
    const bookkeeper = await lawyer(ctx.h, ctx.f, 'BOOKKEEPER');
    for (const headers of [ctx.session(), ctx.session(bookkeeper)]) {
      expect((await setupOf(ctx, 'language=he', headers)).missingItems).toEqual([{ item: 'address', source: 'brand', required: true, fixIn: 'MTB3A', fixUrl: page(ctx.f, 'business') }]);
    }
  });

  it('while a pack is kept, Malafat’s invoicing items keep its link for a Partner only, returnTo included', async () => {
    const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true } });
    const f = await malafatFirm(h);
    const partner = await lawyer(h, f, 'PARTNER');
    seedBrandPack(h, f);
    const session = (p: Person) => ({ ...p.cookie, 'x-mutaba3a-profile': f.organizationId });
    const portalPage = `${ORIGIN}/p/${f.organizationId}/profiles/${f.organizationId}/invoicing`;
    const items = (await read(await h.app.request(`/v1/issuing/setup?language=en&returnTo=${encodeURIComponent(portalPage)}`, { headers: session(partner) }))).missingItems;
    const vat = items.find((i: { item: string }) => i.item === 'vatId');
    expect(vat).toMatchObject({ source: 'invoicing', fixIn: 'MALAFAT', fixUrl: expect.stringContaining('https://sader.malafat.app/admin/settings/invoicing?focus=vatId') });
    expect(new URL(vat.fixUrl).searchParams.get('returnTo')).toBe(portalPage);
    const bookkeeper = await lawyer(h, f, 'BOOKKEEPER');
    const theirs = (await read(await h.app.request('/v1/issuing/setup?language=en', { headers: session(bookkeeper) }))).missingItems;
    expect(theirs.find((i: { item: string }) => i.item === 'vatId')).toEqual({ item: 'vatId', source: 'invoicing', required: true, fixIn: 'MALAFAT' });
    expect(MALAFAT_LINKS.invoicing).toContain('{field}');
  });

  it('after the import the connection keeps Malafat’s templates: numbering still links to Malafat for a Partner', async () => {
    const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true } });
    const f = await malafatFirm(h);
    const partner = await lawyer(h, f, 'PARTNER');
    seedBrandPack(h, f);
    const { runImportBrandPack } = await import('../scripts/import-brand-pack.js');
    expect(await runImportBrandPack({ store: h.store, now: h.now, out: () => {}, err: () => {} }, { profileId: f.organizationId, apply: true })).toBe(0);
    expect(await h.store.brandPacks.get(f.organizationId)).toBeNull();
    const items = (await read(await h.app.request('/v1/issuing/setup?language=en', { headers: { ...partner.cookie, 'x-mutaba3a-profile': f.organizationId } }))).missingItems;
    expect(items.find((i: { item: string }) => i.item === 'numbering')).toMatchObject({ fixIn: 'MALAFAT', fixUrl: expect.stringContaining('https://sader.malafat.app/admin/settings/invoicing?focus=numbering') });
  });

  it('a kept pack’s footer too long is not printed and is named, fixed in MTB3A, without stopping issuing', async () => {
    const ctx = await firm();
    seedBrandPack(ctx.h, ctx.f, { footerNote: null, footerTooLong: true });
    const setup = await setupOf(ctx);
    expect(setup).toMatchObject({ canIssue: true, missingItems: [{ item: 'footer', source: 'brand', required: false, fixIn: 'MTB3A', fixUrl: page(ctx.f, 'brand?tab=documents') }] });
  });
});

/**
 * MUT-1970 (ADR-557, with ONE_BUSINESS_IDENTITY): the overlay ends for the identity. A managed firm's documents print
 * the legal name and address from Business details (the issuer copy), never a kept pack's; contacts, footer and style
 * stay the pack's until it is imported.
 */
describe('one business identity: a kept pack no longer prints the address or the legal identity (MUT-1970)', () => {
  const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', 'session-pepper-with-at-least-32-chars!!');
  async function oneIdentityFirm() {
    const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true, oneBusinessIdentity: true, clientIdentity: { vault: VAULT } } });
    const f = await malafatFirm(h);
    const partner = await lawyer(h, f, 'PARTNER');
    const { conn, key } = await setUpFromMalafat(h, f, partner, { vatId: '515251312', dealerType: 'COMPANY', legalName: 'Sader Law Ltd' }, null);
    seedBrandPack(h, f);
    const session = { ...partner.cookie, 'x-mutaba3a-profile': f.organizationId };
    return { h, f, partner, conn, key, session };
  }

  it('without an address in Business details the pack’s address does not count: the address is missing', async () => {
    const ctx = await oneIdentityFirm();
    const issuer = await read(await ctx.h.app.request('/v1/issuer', { headers: ctx.session }));
    expect(issuer).toMatchObject({ legalName: 'Sader Law Ltd', address: null, phone: '0501234567', documentStyle: 'MODERN' });
    const setup = await read(await ctx.h.app.request('/v1/issuing/setup?language=he', { headers: ctx.session }));
    expect(setup.missingItems).toEqual([expect.objectContaining({ item: 'address', required: true, fixIn: 'MTB3A' })]);
  });

  it('the address and name come from Business details (written through MTB3A); contacts and style stay the pack’s', async () => {
    const ctx = await oneIdentityFirm();
    const { asPartnerFromMalafat } = await import('./helpers/malafat-issuing.js');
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
