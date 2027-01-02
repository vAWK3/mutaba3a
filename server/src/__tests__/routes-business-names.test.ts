import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_LAYOUT } from '../business-brand/defaults.js';
import type { BrandLocale, BusinessNames } from '../repositories/ports.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-2861: a business's name as a person reads it is the one in their language, else the English one, else the main
 * name. GET /v1/me carries the saved names; a firm invite names the firm in the invitation's language; someone not in the
 * business receives none of them.
 */
async function saveNames(h: AccountantHarness, organizationId: string, names: BusinessNames) {
  const locales = (Object.entries(names) as [BrandLocale, string][]).map(([locale, firmName]) => ({ locale, firmName, address: null, tagline: null }));
  const saved = await h.store.businessBrand.save({
    brand: { organizationId, brandColor: '#274b7a', documentLanguages: ['ar'], socialLinks: { linkedin: null, instagram: null, facebook: null, x: null }, replyToEmail: null, disclaimer: null, pageLayout: DEFAULT_PAGE_LAYOUT, locales },
    expectedVersion: 0,
    at: h.now(),
    audit: [],
  });
  expect(saved.kind).toBe('saved');
}

const meOf = async (h: AccountantHarness, p: Person) => read(await h.app.request('/v1/me', { headers: p.auth }));
const profileOf = async (h: AccountantHarness, p: Person, id: string) => ((await meOf(h, p)).profiles as Loose[]).find((profile) => profile.id === id);

async function firm(names: BusinessNames) {
  const h = accountantHarness();
  const rana = await person(h, { displayName: 'Rana Saleh' });
  const firmId = await businessOf(h, rana, 'Saleh & Co');
  expect((await h.app.request(`/admin/v1/organizations/${firmId}`, json({ firmEnabled: true }, ADMIN, 'PATCH'))).status).toBe(200);
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId: rana.userId, tier: 'FIRM', reason: 'MUT-2861 test' }, ADMIN))).status).toBe(201);
  await saveNames(h, firmId, names);
  return { h, rana, firmId };
}

async function inviteMail(h: AccountantHarness, by: Person, firmId: string, email: string, locale: BrandLocale) {
  expect((await h.app.request('/v1/members/invitations', json({ email, role: 'BOOKKEEPER', locale }, { ...by.on(firmId), ...idem() }))).status).toBe(202);
  const mail = h.transport.list({ to: email }).filter((m) => m.template === 'firm-invite').at(-1);
  if (!mail) throw new Error(`no invite mailed to ${email}`);
  return `${mail.subject}\n${mail.text}`;
}

describe('GET /v1/me profile names (MUT-2861)', () => {
  it('carries the names the business filled in, and no `names` when it filled none', async () => {
    const { h, rana, firmId } = await firm({ ar: 'مكتب صالح', en: 'Saleh Accounting' });
    const plain = await businessOf(h, rana, 'Plain Studio');

    const named = await profileOf(h, rana, firmId);
    expect(named).toMatchObject({ name: 'Saleh & Co', names: { ar: 'مكتب صالح', en: 'Saleh Accounting' } });
    expect(named!.names).not.toHaveProperty('he');
    expect(await profileOf(h, rana, plain)).not.toHaveProperty('names');
  });

  it('never gives them to someone who is not in the business', async () => {
    const { h, firmId } = await firm({ ar: 'مكتب صالح', en: 'Saleh Accounting' });
    const outsider = await person(h, { displayName: 'Nasser Odeh' });

    expect(JSON.stringify(await meOf(h, outsider))).not.toMatch(/مكتب صالح|Saleh Accounting/);
    const asThere = await h.app.request('/v1/me', { headers: outsider.on(firmId) });
    expect(await asThere.text()).not.toMatch(/مكتب صالح|Saleh Accounting/);
  });
});

describe('the firm invite mail names the firm in the invitee’s language (MUT-2861)', () => {
  it('uses that language, else English', async () => {
    const { h, rana, firmId } = await firm({ ar: 'مكتب صالح', en: 'Saleh Accounting' });

    const arabic = await inviteMail(h, rana, firmId, 'arabic@studio.ps', 'ar');
    expect(arabic).toContain('مكتب صالح');
    expect(arabic).not.toContain('Saleh Accounting');

    const hebrew = await inviteMail(h, rana, firmId, 'hebrew@studio.ps', 'he');
    expect(hebrew).toContain('Saleh Accounting');
    expect(hebrew).not.toContain('Saleh & Co');
  });

  it('uses the main name when neither that language nor English is filled', async () => {
    const { h, rana, firmId } = await firm({ ar: 'مكتب صالح' });

    const english = await inviteMail(h, rana, firmId, 'english@studio.ps', 'en');
    expect(english).toContain('Saleh & Co');
    expect(english).not.toContain('مكتب صالح');
  });
});
