import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_LAYOUT } from '../../business-brand/defaults.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { runImportPageLayout } from '../import-page-layout.js';

/** MUT-2298 (ADR-700 d7): the one-time copy of a Malafat firm's page layout: the dry run, the write and its refusals. */

const AT = new Date('2026-12-19T10:00:00Z');
const MALAFAT_LAYOUT = { pageSize: 'A4', marginTop: 3.5, marginBottom: 2.5, marginLeft: 2, marginRight: 2, bodyFont: 'Frank Ruhl Libre', headingFont: 'Noto Sans', baseFontSize: 12, lineHeight: 1.5, headingScale: 'FORMAL' };

async function setUp() {
  const store = new MemoryLedgerStore();
  const { personalOrganization } = await store.users.create({ email: 'basel@sader.law', displayName: 'Basel', passwordHash: null, locale: 'ar', personal: { name: 'Sader', slug: 'sader-layout', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
  const lines: string[] = [];
  const errors: string[] = [];
  const deps = { store, now: () => AT, out: (l: string) => lines.push(l), err: (l: string) => errors.push(l) };
  return { store, id: personalOrganization.id, deps, lines, errors };
}

describe('runImportPageLayout', () => {
  it('a dry run prints each key now and what it writes, and writes nothing', async () => {
    const { store, id, deps, lines } = await setUp();
    expect(await runImportPageLayout(deps, { profileId: id, layout: MALAFAT_LAYOUT, apply: false })).toBe(0);
    expect(lines).toContain('[import-page-layout] marginTop | 2.5 | 3.5');
    expect(lines).toContain('[import-page-layout] bodyFont | "Noto Sans" | "Frank Ruhl Libre"');
    expect(lines).toContain('[import-page-layout] customised | false | true');
    expect(lines.at(-1)).toMatch(/dry run/);
    expect(await store.businessBrand.get(id)).toBeNull();
  });

  it('--apply writes the layout with Malafat’s font names, marks it customised, audits it and moves the identity version', async () => {
    const { store, id, deps } = await setUp();
    const identity = await store.partnerEvents.businessIdentityVersion(id);
    expect(await runImportPageLayout(deps, { profileId: id, layout: MALAFAT_LAYOUT, apply: true })).toBe(0);
    expect(await store.businessBrand.get(id)).toMatchObject({ version: 1, pageLayout: MALAFAT_LAYOUT, pageLayoutCustomised: true });
    expect(await store.partnerEvents.businessIdentityVersion(id)).toBe(identity + 1);
    const audit = (await store.audit.listByOrganization(id, 10)).filter((r) => r.action === 'business_brand.layout_imported');
    expect(audit).toEqual([expect.objectContaining({ actorType: 'SYSTEM', metadata: { fields: ['marginTop', 'bodyFont', 'baseFontSize', 'lineHeight', 'headingScale'] } })]);
  });

  it('refuses a layout out of bounds or incomplete, naming the key, and a bad profile id', async () => {
    const { store, id, deps, errors } = await setUp();
    expect(await runImportPageLayout(deps, { profileId: id, layout: { ...MALAFAT_LAYOUT, marginTop: 6 }, apply: true })).toBe(2);
    expect(errors.join('\n')).toContain('marginTop');
    expect(await runImportPageLayout(deps, { profileId: id, layout: { pageSize: 'A4' }, apply: true })).toBe(2);
    expect(await runImportPageLayout(deps, { profileId: 'nope', layout: MALAFAT_LAYOUT, apply: true })).toBe(2);
    expect(await runImportPageLayout(deps, { profileId: '00000000-0000-4000-8000-000000000000', layout: MALAFAT_LAYOUT, apply: true })).toBe(1);
    expect((await store.businessBrand.get(id))?.pageLayout ?? DEFAULT_PAGE_LAYOUT).toEqual(DEFAULT_PAGE_LAYOUT);
  });
});
