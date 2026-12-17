import { describe, expect, it } from 'vitest';
import { brandEditable, changedFields, nextSuggestion, normalizeHex, normalizeHttps, parseBrandTabSearch, tabsMissing } from '../brandRules';

const tiers = (over: Record<string, unknown> = {}) => ({ essential: [], recommended: [], next: null, ...over }) as never;
const setup = (over: Record<string, unknown> = {}) => ({ missing: [], missingItems: undefined, ...over }) as never;

describe('MUT-1883 Branding page rules', () => {
  it('keeps a known tab and drops anything else', () => {
    expect(parseBrandTabSearch({ tab: 'documents' })).toEqual({ tab: 'documents' });
    expect(parseBrandTabSearch({ tab: 'layout' })).toEqual({});
    expect(parseBrandTabSearch({})).toEqual({});
  });

  it('names the one next suggestion and the tab it is set on', () => {
    expect(nextSuggestion(tiers())).toBeNull();
    expect(nextSuggestion(tiers({ next: 'logo' }))).toEqual({ item: 'logo', tab: 'identity', label: 'hosted.malafat.item.logo' });
    expect(nextSuggestion(tiers({ next: 'stamp' }))?.tab).toBe('documents');
  });

  it('dots Identity for a missing essential and Invoicing for what the setup lacks beyond the business', () => {
    expect([...tabsMissing({ tiers: tiers() }, setup())]).toEqual([]);
    expect([...tabsMissing({ tiers: tiers({ essential: ['contact'] }) }, undefined)]).toEqual(['identity']);
    expect([...tabsMissing({ tiers: tiers() }, setup({ missing: ['NUMBERING'] }))]).toEqual(['invoicing']);
    const items = [
      { item: 'address', source: 'brand', required: true, fixIn: 'MTB3A' },
      { item: 'numbering', source: 'invoicing', required: true, fixIn: 'MALAFAT' },
    ];
    expect([...tabsMissing({ tiers: tiers() }, setup({ missingItems: items }))]).toEqual(['invoicing']);
    expect([...tabsMissing({ tiers: tiers() }, setup({ missingItems: [items[0]] }))]).toEqual([]);
  });

  it('lets owners and a Malafat firm’s Partners edit; a Bookkeeper reads', () => {
    expect(brandEditable({ owned: true, role: null, managedInMalafat: false, writerOfRecord: null })).toBe(true);
    expect(brandEditable({ owned: false, role: null, managedInMalafat: false, writerOfRecord: null })).toBe(false);
    expect(brandEditable({ owned: false, role: 'OWNER', managedInMalafat: true, writerOfRecord: 'MALAFAT' })).toBe(true);
    expect(brandEditable({ owned: true, role: 'BOOKKEEPER', managedInMalafat: true, writerOfRecord: 'MALAFAT' })).toBe(false);
  });

  it('reads a colour as #rrggbb', () => {
    expect(normalizeHex('#1E3A8A')).toBe('#1e3a8a');
    expect(normalizeHex(' 0f5c55 ')).toBe('#0f5c55');
    expect(normalizeHex('#123')).toBeNull();
    expect(normalizeHex('blue')).toBeNull();
  });

  it('takes https links only, adding the scheme to a bare address', () => {
    expect(normalizeHttps('linkedin.com/in/sader')).toBe('https://linkedin.com/in/sader');
    expect(normalizeHttps('https://x.com/sader')).toBe('https://x.com/sader');
    expect(normalizeHttps('http://x.com/sader')).toBeNull();
    expect(normalizeHttps('javascript:alert(1)')).toBeNull();
    expect(normalizeHttps('sader')).toBeNull();
    expect(normalizeHttps('  ')).toBeNull();
  });

  it('lists the fields a save changes, blanks as none', () => {
    expect(changedFields({ phone: '050', email: '' }, { phone: '050 ', email: '' })).toEqual([]);
    expect(changedFields({ phone: '050', email: '' }, { phone: '052', email: 'a@b.co' })).toEqual(['phone', 'email']);
  });
});
