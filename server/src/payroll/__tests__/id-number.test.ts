import { describe, expect, it } from 'vitest';
import { digestId, IdNumberVault, isValidIlId, last4, parseIdNumber } from '../id-number.js';

/** MUT-992 (ADR-393 d2): reading, sealing and digesting an employee's ID or passport number. */
describe('isValidIlId', () => {
  it.each(['123456782', '000000018', '039337423'])('accepts %s (check digit)', (id) => expect(isValidIlId(id)).toBe(true));
  it.each(['123456789', '000000000', '12345678', 'abcdefghi', '1234567820'])('refuses %s', (id) => expect(isValidIlId(id)).toBe(false));
});

describe('parseIdNumber', () => {
  it('reads digits as an Israeli ID: spaces and dashes dropped, padded to 9, check digit tested', () => {
    expect(parseIdNumber(' 12345678-2 ')).toEqual({ ok: true, id: { type: 'IL_ID', value: '123456782' } });
    expect(parseIdNumber('18')).toEqual({ ok: true, id: { type: 'IL_ID', value: '000000018' } });
    expect(parseIdNumber('123456789')).toEqual({ ok: false, reason: 'ID_NUMBER_INVALID' });
    expect(parseIdNumber('1234567890')).toEqual({ ok: false, reason: 'ID_NUMBER_INVALID' });
  });

  it('reads letters and digits as a passport number, upper-cased, 5 to 20, no check digit', () => {
    expect(parseIdNumber('p1234567')).toEqual({ ok: true, id: { type: 'PASSPORT', value: 'P1234567' } });
    expect(parseIdNumber('12345678', 'PASSPORT')).toEqual({ ok: true, id: { type: 'PASSPORT', value: '12345678' } });
    expect(parseIdNumber('AB12')).toEqual({ ok: false, reason: 'ID_NUMBER_INVALID' });
    expect(parseIdNumber('A'.repeat(21))).toEqual({ ok: false, reason: 'ID_NUMBER_INVALID' });
    expect(parseIdNumber('AB 12/34!')).toEqual({ ok: false, reason: 'ID_NUMBER_INVALID' });
  });

  it('a type that disagrees with the number is refused', () => {
    expect(parseIdNumber('P1234567', 'IL_ID')).toEqual({ ok: false, reason: 'ID_NUMBER_INVALID' });
  });
});

describe('IdNumberVault', () => {
  const vault = new IdNumberVault('payroll-test-key-with-at-least-32-characters', 'pepper-with-at-least-32-characters-long');

  it('seals: the stored column never holds the number, and opens back to it', () => {
    const id = { type: 'IL_ID' as const, value: '123456782' };
    const columns = vault.columns(id);
    expect(columns.idNumberSealed).not.toContain('123456782');
    expect(columns.idNumberSealed).toMatch(/^v1\./);
    expect(columns.idNumberLast4).toBe('6782');
    expect(vault.open(columns.idNumberSealed)).toEqual(id);
    // A fresh nonce each time; the digest is stable.
    expect(vault.columns(id).idNumberSealed).not.toBe(columns.idNumberSealed);
    expect(vault.columns(id).idNumberDigest).toBe(columns.idNumberDigest);
  });

  it('clears to three nulls, and a sealed value under another key opens to null', () => {
    expect(vault.columns(null)).toEqual({ idNumberSealed: null, idNumberDigest: null, idNumberLast4: null });
    const other = new IdNumberVault('another-key-with-at-least-32-characters!!', 'pepper-with-at-least-32-characters-long');
    expect(other.open(vault.columns({ type: 'PASSPORT', value: 'P1234567' }).idNumberSealed)).toBeNull();
    expect(vault.open(null)).toBeNull();
    expect(vault.open('garbage')).toBeNull();
  });

  it('digests by type and pepper: an ID and a passport with the same characters differ, as do two peppers', () => {
    const a = digestId('pepper-one-with-at-least-32-characters!!', { type: 'IL_ID', value: '123456782' });
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(digestId('pepper-one-with-at-least-32-characters!!', { type: 'PASSPORT', value: '123456782' })).not.toBe(a);
    expect(digestId('pepper-two-with-at-least-32-characters!!', { type: 'IL_ID', value: '123456782' })).not.toBe(a);
    expect(last4({ type: 'PASSPORT', value: 'P1234567' })).toBe('4567');
  });
});
