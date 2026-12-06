import { describe, expect, it } from 'vitest';
import { copiesAddressOf, copiesLocalPartOf, COPIES_LOCAL_PATTERN, isCopiesAddress, newCopiesLocalPart } from '../copies-address.js';
import { normalizeNumber } from '../read-number.js';

describe('MUT-1297 the copies address', () => {
  it('a new local part is inv- plus 12 typeable characters, never twice', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 1_000; i++) {
      const local = newCopiesLocalPart();
      expect(local).toMatch(/^inv-[a-hj-km-np-z2-9]{12}$/);
      expect(local.slice(4)).not.toMatch(/[01ilo]/);
      seen.add(local);
    }
    expect(seen.size).toBe(1_000);
    expect(COPIES_LOCAL_PATTERN.test('inv-7k2m9q4xwd3p')).toBe(true);
  });

  it('knows a copies address on the receipts domain, in any case', () => {
    expect(isCopiesAddress('inv-7k2m9q4xwd3p@mtb3a.cloud')).toBe(true);
    expect(isCopiesAddress('INV-7K2M9Q4XWD3P@MTB3A.CLOUD')).toBe(true);
    expect(copiesLocalPartOf(' Inv-7k2m9q4xwd3p@mtb3a.cloud ')).toBe('inv-7k2m9q4xwd3p');
    for (const not of ['receipts@mtb3a.cloud', 'inv-7k2m9q4xwd3p@mtb3a.com', 'inv-short@mtb3a.cloud', 'inv-7k2m9q4xwd3p+x@mtb3a.cloud', 'Shop <inv-7k2m9q4xwd3p@mtb3a.cloud>', 'inv-7k2m9q4xwd3o@mtb3a.cloud', '']) {
      expect(isCopiesAddress(not), not).toBe(false);
    }
  });

  it('the address is the local part on the receipts domain', () => {
    expect(copiesAddressOf('inv-7k2m9q4xwd3p')).toBe('inv-7k2m9q4xwd3p@mtb3a.cloud');
  });
});

describe('MUT-1297 the read number', () => {
  it('is trimmed, upper-cased and without inner spaces', () => {
    expect(normalizeNumber(' inv 3381 ')).toBe('INV3381');
    expect(normalizeNumber('3381')).toBe('3381');
    expect(normalizeNumber(null)).toBeNull();
    expect(normalizeNumber('   ')).toBeNull();
    expect(normalizeNumber('9'.repeat(65))).toBeNull();
  });
});
