import { describe, expect, it } from 'vitest';
import { fixUrlOf, firstFix, isManagedInMalafat, mayAskOnMalafatFirm, onMalafatFirm, requiredMissing, returnToSetup } from '../malafatFirm';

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
});
