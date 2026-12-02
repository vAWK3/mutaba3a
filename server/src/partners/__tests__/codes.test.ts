import { describe, expect, it } from 'vitest';
import { generatePartnerCode, normalizePartnerCode, PARTNER_CODE_ALPHABET, PARTNER_CODE_LENGTH } from '../codes.js';

describe('MUT-580 partner codes', () => {
  it('draws ten Crockford base32 characters, never I, L, O or U', () => {
    for (let i = 0; i < 200; i++) {
      const code = generatePartnerCode();
      expect(code).toHaveLength(PARTNER_CODE_LENGTH);
      expect([...code].every((ch) => PARTNER_CODE_ALPHABET.includes(ch))).toBe(true);
      expect(code).not.toMatch(/[ILOU]/);
    }
  });

  it('normalises what a person types: case, spaces, dashes and look-alikes', () => {
    expect(normalizePartnerCode('7k3q-w9xh 2m')).toBe('7K3QW9XH2M');
    expect(normalizePartnerCode('o1l1iOOOOO')).toBe('0111100000');
  });

  it('refuses anything that cannot be a code', () => {
    expect(normalizePartnerCode('')).toBeNull();
    expect(normalizePartnerCode('7K3QW9XH2')).toBeNull();
    expect(normalizePartnerCode('7K3QW9XH2MM')).toBeNull();
    expect(normalizePartnerCode('7K3QW9XH2U')).toBeNull();
    expect(normalizePartnerCode('../../admin')).toBeNull();
  });
});
