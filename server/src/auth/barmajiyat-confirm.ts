import type { LedgerStore, SessionRecord, UserRecord } from '../repositories/ports.js';

/**
 * MUT-2586: "Confirm it's you" on the Barmajiyat page, in place of MTB3A's own password. An account that started from
 * Barmajiyat has a random password nobody knows, so it could not close itself. POST /v1/sessions/current/confirm stamps
 * `sessions.confirmedAt`; for 10 minutes closing the account, adding a passkey and the two-step routes take it instead.
 *
 * It is never an operator's step-up (`stepUpAt`, ADR-212), never the second step (`twoFactorAt`) and never
 * `credentialsVerifiedAt`, which the password-change revocation reads. A password change clears it.
 */
export const BARMAJIYAT_CONFIRM_ENDPOINT = 'POST /v1/sessions/current/confirm';
export const BARMAJIYAT_CONFIRM_WINDOW_MS = 10 * 60_000;

/** Whether this session's confirmation still counts: under 10 minutes old, and by the Barmajiyat account connected now. Never for an operator. */
export async function isBarmajiyatConfirmed(store: Pick<LedgerStore, 'barmajiyatIdentities'>, user: UserRecord, session: SessionRecord, now: Date): Promise<boolean> {
  if (user.operatorAt !== null || !session.confirmedAt) return false;
  const age = now.getTime() - session.confirmedAt.getTime();
  if (age < 0 || age > BARMAJIYAT_CONFIRM_WINDOW_MS) return false;
  const link = await store.barmajiyatIdentities.findByUser(user.id);
  return link !== null && link.linkedAt.getTime() <= session.confirmedAt.getTime();
}
