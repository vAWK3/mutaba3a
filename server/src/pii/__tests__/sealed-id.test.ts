import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { IdNumberVault } from '../../payroll/id-number.js';
import { PROFILE_PII_CONTEXT, profileIdVault, SealedIdVault } from '../sealed-id.js';

/**
 * MUT-1406 (ADR-474 d3): one sealed-ID helper for payroll and the profile's tax identity. Payroll's columns are
 * byte-compatible with what MUT-992 wrote (the same digest, and a seal the old code opens); the profile's use their own
 * contexts, so a payroll seal never opens as a profile's and the digests differ.
 */
const KEY = 'sealed-id-test-key-with-at-least-32-characters';
const PEPPER = 'pepper-with-at-least-32-characters-long';
const ID = { type: 'IL_ID' as const, value: '123456782' };

describe('SealedIdVault', () => {
  it('payroll: the digest is MUT-992’s, byte for byte, and its seals open both ways', () => {
    const payroll = new IdNumberVault(KEY, PEPPER);
    const expected = createHmac('sha256', PEPPER).update(`payroll-id\u0000IL_ID\u0000123456782`).digest('hex');
    expect(payroll.columns(ID).idNumberDigest).toBe(expected);
    const generic = new SealedIdVault(KEY, PEPPER, { box: 'mutaba3a/payroll-pii/v1', digest: 'payroll-id' });
    expect(generic.open(payroll.columns(ID).idNumberSealed)).toEqual(ID);
    expect(payroll.open(generic.columns(ID).idNumberSealed)).toEqual(ID);
  });

  it('profile: its own contexts; a payroll seal never opens, and the digest differs', () => {
    const profile = profileIdVault(KEY, PEPPER);
    const payroll = new IdNumberVault(KEY, PEPPER);
    expect(PROFILE_PII_CONTEXT).toBe('mutaba3a/profile-pii/v1');
    const cols = profile.columns(ID);
    expect(cols.idNumberSealed).not.toContain('123456782');
    expect(cols.idNumberLast4).toBe('6782');
    expect(profile.open(cols.idNumberSealed)).toEqual(ID);
    expect(profile.open(payroll.columns(ID).idNumberSealed)).toBeNull();
    expect(cols.idNumberDigest).not.toBe(payroll.columns(ID).idNumberDigest);
    expect(profile.digest(ID)).toBe(cols.idNumberDigest);
  });

  it('clears to three nulls', () => {
    expect(profileIdVault(KEY, PEPPER).columns(null)).toEqual({ idNumberSealed: null, idNumberDigest: null, idNumberLast4: null });
  });
});
