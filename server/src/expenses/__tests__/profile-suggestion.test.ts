import { describe, expect, it } from 'vitest';
import { suggestProfileForVendor, vendorKeyOf } from '../profile-suggestion.js';

/** MUT-1390: the pure rule, shared by the MCP suggestion and the statements' per-row profile (MUT-1358). */
describe('suggestProfileForVendor', () => {
  const key = vendorKeyOf('Rana Studio');

  it('suggests the one profile the vendor was filed in', () => {
    expect(suggestProfileForVendor([{ profileId: 'A', vendorKey: key }], key)).toBe('A');
    expect(suggestProfileForVendor([{ profileId: 'A', vendorKey: key }, { profileId: 'A', vendorKey: key }], key)).toBe('A');
  });

  it('suggests nothing when the vendor was filed in more than one profile', () => {
    expect(suggestProfileForVendor([{ profileId: 'A', vendorKey: key }, { profileId: 'B', vendorKey: key }], key)).toBeNull();
  });

  it('suggests nothing for an unknown vendor, and ignores other vendors', () => {
    expect(suggestProfileForVendor([], key)).toBeNull();
    expect(suggestProfileForVendor([{ profileId: 'A', vendorKey: vendorKeyOf('Other') }], key)).toBeNull();
  });

  it('suggests nothing when no vendor was typed', () => {
    expect(suggestProfileForVendor([{ profileId: 'A', vendorKey: '' }], vendorKeyOf(undefined))).toBeNull();
    expect(suggestProfileForVendor([{ profileId: 'A', vendorKey: '' }], vendorKeyOf('  '))).toBeNull();
  });

  it('keeps Arabic and Hebrew spellings as typed: the key folds case, tashkeel and letter variants only', () => {
    expect(vendorKeyOf('كارفور')).toBe(vendorKeyOf('كَارفور'));
    expect(vendorKeyOf('כרמל')).not.toBe(vendorKeyOf('كارفور'));
    expect(suggestProfileForVendor([{ profileId: 'A', vendorKey: vendorKeyOf('כרמל') }], vendorKeyOf('כרמל'))).toBe('A');
    expect(suggestProfileForVendor([{ profileId: 'A', vendorKey: vendorKeyOf('כרמל') }], vendorKeyOf('كارفور'))).toBeNull();
  });
});
