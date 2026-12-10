import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { TwoFactorKeys } from '../two-factor.js';
import { twoFactorSealKeys } from '../../config.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { resealTwoFactor } from '../../scripts/reseal-two-factor.js';

/** MUT-838: TWO_FACTOR_SEAL_KEY rotates with no re-enrolment. */
const OLD = 'old-two-factor-seal-key-with-32-characters!';
const NEW = 'new-two-factor-seal-key-with-32-characters!';
const AT = new Date('2026-12-10T10:00:00Z');

describe('TwoFactorKeys with a key list', () => {
  it('seals under the newest key and opens what any key sealed', () => {
    const before = new TwoFactorKeys(OLD).sealSecret('JBSWY3DPEHPK3PXP');
    const rotated = new TwoFactorKeys([NEW, OLD]);
    expect(rotated.openSecret(before)).toBe('JBSWY3DPEHPK3PXP');
    expect(rotated.sealedUnderNewest(before)).toBe(false);
    const after = rotated.sealSecret('JBSWY3DPEHPK3PXP');
    expect(new TwoFactorKeys(NEW).openSecret(after)).toBe('JBSWY3DPEHPK3PXP');
    expect(new TwoFactorKeys(OLD).openSecret(after)).toBeNull();
  });

  it('a key that is not in the list opens nothing', () => {
    expect(new TwoFactorKeys(NEW).openSecret(new TwoFactorKeys(OLD).sealSecret('x'))).toBeNull();
  });

  it('a recovery code stored under the old key is still found by its digest after the rotation', () => {
    const user = randomUUID();
    const stored = new TwoFactorKeys(OLD).recoveryDigest(user, 'abcd-efgh');
    const rotated = new TwoFactorKeys([NEW, OLD]);
    expect(rotated.recoveryDigests(user, 'abcd-efgh')).toContain(stored);
    expect(rotated.recoveryDigest(user, 'abcd-efgh')).not.toBe(stored);
  });

  it('refuses an empty list', () => {
    expect(() => new TwoFactorKeys([])).toThrow();
  });
});

describe('twoFactorSealKeys (config)', () => {
  it('lists the current key first, then the earlier ones; off production the pepper stands in', () => {
    expect(twoFactorSealKeys({ TWO_FACTOR_SEAL_KEY: NEW, TWO_FACTOR_SEAL_KEY_PREVIOUS: ` ${OLD} , `, SESSION_TOKEN_PEPPER: 'p' })).toEqual([NEW, OLD]);
    expect(twoFactorSealKeys({ SESSION_TOKEN_PEPPER: 'pepper-value' })).toEqual(['pepper:pepper-value']);
  });
});

describe('resealTwoFactor', () => {
  async function enrolled(keys: TwoFactorKeys, secret: string) {
    const store = new MemoryLedgerStore();
    const userId = randomUUID();
    // The two-factor row needs its person; only the id matters here.
    (store as unknown as { people: Map<string, unknown> }).people.set(userId, {});
    await store.twoFactor.enable({ userId, method: 'totp', totpSecretSealed: keys.sealSecret(secret), lastUsedStep: null, recoveryDigests: [], at: AT, keepSessionId: null, audit: [] });
    return { store, userId };
  }

  it('moves every secret under the newest key, after which the old key can go', async () => {
    const { store, userId } = await enrolled(new TwoFactorKeys(OLD), 'JBSWY3DPEHPK3PXP');
    const rotated = new TwoFactorKeys([NEW, OLD]);
    expect(await resealTwoFactor(store, rotated, { dry: true })).toMatchObject({ total: 1, resealed: 1 });
    expect((await store.twoFactor.get(userId))?.totpSecretSealed && new TwoFactorKeys(NEW).openSecret((await store.twoFactor.get(userId))!.totpSecretSealed!)).toBeNull();

    expect(await resealTwoFactor(store, rotated)).toEqual({ total: 1, resealed: 1, alreadyCurrent: 0, unopenable: [] });
    expect(new TwoFactorKeys(NEW).openSecret((await store.twoFactor.get(userId))!.totpSecretSealed!)).toBe('JBSWY3DPEHPK3PXP');
    // Idempotent.
    expect(await resealTwoFactor(store, rotated)).toEqual({ total: 1, resealed: 0, alreadyCurrent: 1, unopenable: [] });
  });

  it('names a person whose secret no listed key opens, and leaves it as it is', async () => {
    const { store, userId } = await enrolled(new TwoFactorKeys(OLD), 'JBSWY3DPEHPK3PXP');
    const before = (await store.twoFactor.get(userId))!.totpSecretSealed;
    expect(await resealTwoFactor(store, new TwoFactorKeys(NEW))).toEqual({ total: 1, resealed: 0, alreadyCurrent: 0, unopenable: [userId] });
    expect((await store.twoFactor.get(userId))!.totpSecretSealed).toBe(before);
  });

  it('resealTotp writes only while the stored value is still the one read', async () => {
    const { store, userId } = await enrolled(new TwoFactorKeys(OLD), 'JBSWY3DPEHPK3PXP');
    expect(await store.twoFactor.resealTotp(userId, 'not-the-stored-value', 'x')).toBe(false);
    expect((await store.twoFactor.get(userId))!.totpSecretSealed).not.toBe('x');
  });
});
