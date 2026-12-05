import { ownedProfilesOf } from '../personal-profile.js';
import type { LedgerStore, Organization, ReceiptEmailSenderRecord, UserRecord } from '../repositories/ports.js';
import { liveSenderFor, type ReconcileStore } from './access.js';
import { displaySenderEmail, senderEmailKey } from './senders.js';

/**
 * ADR-389 D1 / AC10, MUT-1304: the account's own sign-in email is an implicit VERIFIED sender, once that address is
 * verified. It is made here, the one place, for both its routes (the screen's first read, `profile` the one the person
 * opened it from) and the intake (a forward from that address, `profile` their personal one), so the person never has to
 * open Receipts by email first.
 */

export type AccountSenderStore = Pick<LedgerStore, 'receiptEmailSenders'>;

/** Makes the account-email sender pointing at `profile`; a no-op when the address is unverified or the person already has one. */
export async function ensureAccountEmailSender(
  store: AccountSenderStore,
  user: UserRecord,
  own: readonly ReceiptEmailSenderRecord[],
  profile: Organization | null,
  now: Date,
): Promise<'created' | 'skipped'> {
  if (!user.emailVerifiedAt || !profile || own.some((s) => s.isAccountEmail)) return 'skipped';
  const result = await store.receiptEmailSenders.add({
    userId: user.id,
    organizationId: profile.id,
    email: displaySenderEmail(user.email),
    emailKey: senderEmailKey(user.email),
    locale: user.locale,
    verified: true,
    tokenDigest: null,
    tokenExpiresAt: null,
    isAccountEmail: true,
    at: now,
    max: Number.MAX_SAFE_INTEGER,
  });
  return result.kind === 'created' ? 'created' : 'skipped';
}

export type AccountEmailStore = AccountSenderStore & ReconcileStore & Pick<LedgerStore, 'users'>;

/**
 * The intake's fallback when no VERIFIED sender row holds `address`: the active person whose verified sign-in email it
 * is, and who has the door (`canReceive`), gets their account-email sender made on their personal profile, then the
 * usual live check (VERIFIED, owner can still write). Null for anyone else: an unverified or disabled account, an
 * address another account holds (the caller checked rows first), a person without the door (nothing is created).
 */
export async function accountEmailSenderFor(
  store: AccountEmailStore,
  address: string,
  at: Date,
  options: { accountantAccess: boolean },
  canReceive: (userId: string) => Promise<boolean>,
): Promise<ReceiptEmailSenderRecord | null> {
  const user = await store.users.findByEmail(displaySenderEmail(address));
  if (!user || user.status !== 'ACTIVE' || !user.emailVerifiedAt) return null;
  if (!(await canReceive(user.id))) return null;
  const personal = (await ownedProfilesOf(store, user.id)).find((p) => p.personalOwnerUserId === user.id) ?? null;
  const own = await store.receiptEmailSenders.listForUser(user.id);
  await ensureAccountEmailSender(store, user, own, personal, at);
  return liveSenderFor(store, senderEmailKey(user.email), at, options);
}
