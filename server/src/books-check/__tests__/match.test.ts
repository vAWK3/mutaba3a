import { describe, expect, it } from 'vitest';
import { dataFingerprint } from '../fingerprint.js';
import { normalizeDocumentNumber } from '../../expenses/identifiers.js';
import { isTypingSlip, notesAmounts, transpositions } from '../match.js';

describe('MUT-1060 matching helpers', () => {
  it('reads original amounts written in notes, either order, symbols or codes', () => {
    expect(notesAmounts('Paid USD 20.00 on card')).toEqual([{ currency: 'USD', minor: 2000n }]);
    expect(notesAmounts('$19 for hosting')).toEqual([{ currency: 'USD', minor: 1900n }]);
    expect(notesAmounts('35,5 EUR')).toEqual([{ currency: 'EUR', minor: 3550n }]);
    expect(notesAmounts('JOD 12.345')).toEqual([{ currency: 'JOD', minor: 12345n }]);
    expect(notesAmounts('no money here')).toEqual([]);
    expect(notesAmounts(null)).toEqual([]);
  });

  it('a typing slip: two adjacent digits swapped, a dropped decimal, or within 1%; equal is not a slip', () => {
    expect(isTypingSlip(15303n, 15300n)).toBe(true);
    expect(isTypingSlip(15330n, 15303n)).toBe(true);
    expect(isTypingSlip(1530n, 15300n)).toBe(true);
    expect(isTypingSlip(10000n, 10100n)).toBe(true);
    expect(isTypingSlip(10000n, 10200n)).toBe(false);
    expect(isTypingSlip(5000n, 5000n)).toBe(false);
    expect(transpositions(1234n).sort()).toEqual([1243n, 1324n, 2134n]);
  });

  it('document numbers compare without prefixes, punctuation or case', () => {
    expect(normalizeDocumentNumber('Invoice UESWCH-00020')).toBe('UESWCH00020');
    expect(normalizeDocumentNumber('INV-ueswch 00020')).toBe('UESWCH00020');
    expect(normalizeDocumentNumber('#12')).toBeNull();
    expect(normalizeDocumentNumber(null)).toBeNull();
  });

  it('a fingerprint is the same in any order and moves with a version', () => {
    const a = dataFingerprint([{ id: 'x', version: 1 }, { id: 'y', version: 3 }]);
    expect(dataFingerprint([{ id: 'y', version: 3 }, { id: 'x', version: 1 }])).toBe(a);
    expect(dataFingerprint([{ id: 'y', version: 4 }, { id: 'x', version: 1 }])).not.toBe(a);
  });
});
