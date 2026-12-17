import { describe, expect, it } from 'vitest';
import { appFixOf, fixable, fixUrlOf, firstFix, hrefOfAppFix, isManagedInMalafat, mayAskOnMalafatFirm, onMalafatFirm, requiredMissing, returnToSetup } from '../malafatFirm';

const item = (name: string, over: Record<string, unknown> = {}) => ({ item: name, source: 'brand', required: true, ...over }) as never;

describe('MUT-727 Malafat firm rules', () => {
  it('a firm is one Malafat syncs or writes', () => {
    expect(onMalafatFirm({ managedInMalafat: true, writerOfRecord: null })).toBe(true);
    expect(onMalafatFirm({ managedInMalafat: false, writerOfRecord: 'MALAFAT' })).toBe(true);
    expect(onMalafatFirm({ managedInMalafat: false, writerOfRecord: null })).toBe(false);
    expect(onMalafatFirm(null)).toBe(false);
  });

  it('Partners and Bookkeepers ask; Submitters never', () => {
    const firm = (role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER' | null) => ({ managedInMalafat: true, writerOfRecord: null, role }) as never;
    expect(mayAskOnMalafatFirm(firm('OWNER'))).toBe(true);
    expect(mayAskOnMalafatFirm(firm('BOOKKEEPER'))).toBe(true);
    expect(mayAskOnMalafatFirm(firm('SUBMITTER'))).toBe(false);
    expect(mayAskOnMalafatFirm(firm(null))).toBe(false);
  });

  it('reads managedBy and the required items', () => {
    expect(isManagedInMalafat({ managedBy: 'MALAFAT' })).toBe(true);
    expect(isManagedInMalafat({})).toBe(false);
    expect(requiredMissing([item('address'), item('footer', { required: false })]).map((i) => i.item)).toEqual(['address']);
    expect(requiredMissing(undefined)).toEqual([]);
  });

  it('opens only https links, the first fixable item first', () => {
    expect(fixUrlOf(item('address', { fixUrl: 'https://a.malafat.app/x' }))).toBe('https://a.malafat.app/x');
    expect(fixUrlOf(item('address', { fixUrl: 'javascript:alert(1)' }))).toBeNull();
    expect(fixUrlOf(item('address', { fixUrl: 'http://a.malafat.app/x' }))).toBeNull();
    expect(fixUrlOf(item('address'))).toBeNull();
    expect(firstFix([item('firmName'), item('address', { fixUrl: 'https://a.malafat.app/x' })])?.item).toBe('address');
    expect(firstFix([item('firmName')])).toBeNull();
  });

  it('returns to the profile’s Invoicing page', () => {
    expect(returnToSetup('p1')).toBe(`${window.location.origin}/p/p1/profiles/p1/invoicing`);
  });

  describe('MUT-1883 fixes in MTB3A', () => {
    const mtb3a = (name: string, over: Record<string, unknown> = {}) => item(name, { fixIn: 'MTB3A', ...over });

    it('never opens an MTB3A item’s link in a new tab, and every MTB3A item is fixable', () => {
      expect(fixUrlOf(mtb3a('address', { fixUrl: 'https://app.mtb3a.com/p/p1/profiles/p1/business' }))).toBeNull();
      expect(fixable(mtb3a('contact'))).toBe(true);
      expect(fixable(item('numbering', { fixIn: 'MALAFAT' }))).toBe(false);
      expect(firstFix([item('numbering', { fixIn: 'MALAFAT' }), mtb3a('contact')])?.item).toBe('contact');
    });

    it('drops the portal origin from the server’s link, keeping its tab', () => {
      const fix = appFixOf(mtb3a('contact', { fixUrl: 'https://app.mtb3a.com/p/p1/profiles/p1/brand?tab=identity' }), 'p1');
      expect(fix).toEqual({ to: '/p/p1/profiles/p1/brand', search: { tab: 'identity' } });
      expect(hrefOfAppFix(fix!)).toBe('/p/p1/profiles/p1/brand?tab=identity');
    });

    it('builds the page from the item when the server sends no link', () => {
      expect(appFixOf(mtb3a('address'), 'p1')).toEqual({ to: '/p/p1/profiles/p1/business', search: {} });
      expect(appFixOf(mtb3a('footer'), 'p1')).toEqual({ to: '/p/p1/profiles/p1/brand', search: { tab: 'documents' } });
      expect(appFixOf(mtb3a('firmName', { fixUrl: 'https://evil.example/elsewhere' }), 'p1')).toEqual({ to: '/p/p1/profiles/p1/business', search: {} });
    });

    it('has no in-app page for a Malafat item (or an older API without fixIn)', () => {
      expect(appFixOf(item('numbering', { fixIn: 'MALAFAT', fixUrl: 'https://a.malafat.app/x' }), 'p1')).toBeNull();
      expect(appFixOf(item('address'), 'p1')).toBeNull();
    });
  });
});
