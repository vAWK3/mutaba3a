import { landingProfileOf } from '../profile-visibility.js';
import type { LedgerStore, Organization, ReceiptEmailSenderRecord, UserRecord } from '../repositories/ports.js';
import { liveSenderFor, targetAccessOf, type ReconcileStore } from './access.js';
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

/** MUT-2123: where a person's mail files when nothing else says (default, else first owned business, else Personal); null if they have no profile. */
export async function landingOrganizationOf(store: Pick<LedgerStore, 'memberships' | 'organizations'>, user: UserRecord): Promise<Organization | null> {
  const id = await landingProfileOf(store, user);
  return id ? store.organizations.getById(id) : null;
}

/**
 * MUT-2123 (epic MUT-2120): the profile a sender's mail files on. A sender row is the person's own choice and files where
 * it points, except the account-email sender while it still points at the person's own Personal profile (what it was
 * made with before this ticket): that follows the landing profile, so a changed default, a hidden Personal or a business
 * made later takes effect without rewriting rows. The landing profile counts only where the person may add receipts.
 * Resolved at intake and on the screen, never stored; a person with only Personal stays on Personal.
 */
export async function senderProfileOf(store: ReconcileStore & Pick<LedgerStore, 'users'>, sender: ReceiptEmailSenderRecord, options: { accountantAccess: boolean }): Promise<Organization | null> {
  const own = await store.organizations.getById(sender.organizationId);
  if (!own || !sender.isAccountEmail || own.personalOwnerUserId !== sender.userId) return own;
  const user = await store.users.getById(sender.userId);
  const landing = user ? await landingOrganizationOf(store, user) : null;
  if (!landing || landing.id === own.id) return own;
  const { access } = await targetAccessOf(store, sender.userId, landing.id, options);
  return access === 'write' ? landing : own;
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
  const landing = await landingOrganizationOf(store, user);
  const own = await store.receiptEmailSenders.listForUser(user.id);
  await ensureAccountEmailSender(store, user, own, landing, at);
  return liveSenderFor(store, senderEmailKey(user.email), at, options);
}
