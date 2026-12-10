import { loadConfig, twoFactorSealKeys } from '../config.js';
import { createLogger } from '../logger.js';
import { TwoFactorKeys } from '../auth/two-factor.js';
import { PrismaLedgerStore } from '../repositories/prisma.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MUT-838: re-seals every stored authenticator secret under the newest key. Idempotent; a secret no key opens is
 * counted, left as it is and named by user id for the operator (that person resets with `two-factor-reset`).
 */
export async function resealTwoFactor(
  store: Pick<LedgerStore, 'twoFactor'>,
  keys: TwoFactorKeys,
  options: { dry?: boolean } = {},
): Promise<{ total: number; resealed: number; alreadyCurrent: number; unopenable: string[] }> {
  const rows = await store.twoFactor.listTotpSecrets();
  const result = { total: rows.length, resealed: 0, alreadyCurrent: 0, unopenable: [] as string[] };
  for (const { userId, sealed } of rows) {
    if (keys.sealedUnderNewest(sealed)) {
      result.alreadyCurrent += 1;
      continue;
    }
    const plain = keys.openSecret(sealed);
    if (plain === null) {
      result.unopenable.push(userId);
      continue;
    }
    if (options.dry || (await store.twoFactor.resealTotp(userId, sealed, keys.sealSecret(plain)))) result.resealed += 1;
  }
  return result;
}


/**
 *   npm run two-factor:reseal -- [--dry]
 * Run after adding the new key first in TWO_FACTOR_SEAL_KEY (and the old one in TWO_FACTOR_SEAL_KEY_PREVIOUS) and
 * deploying; once it reports no secret left under an old key, drop the old key. Prints counts and user ids only.
 */
const isMain = process.argv[1]?.endsWith('reseal-two-factor.ts') || process.argv[1]?.endsWith('reseal-two-factor.js');
if (isMain) {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const store = PrismaLedgerStore.connect(config.DATABASE_URL);
  try {
    const result = await resealTwoFactor(store, new TwoFactorKeys(twoFactorSealKeys(config)), { dry: process.argv.includes('--dry') });
    logger.info({ ...result, dry: process.argv.includes('--dry') }, 'two-factor reseal finished');
    if (result.unopenable.length > 0) process.exitCode = 1;
  } catch (err) {
    logger.error({ err }, 'two-factor reseal failed');
    process.exitCode = 1;
  } finally {
    await store.disconnect();
  }
}
