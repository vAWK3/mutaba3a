/**
 * MUT-1072 (epic MUT-1067): the rules of a receipts-by-email sender, pure. A sender is an address a person controls,
 * verified by a link mailed to it, pointing to one profile its forwards file into. The intake (MUT-1073) files a
 * forward only from a VERIFIED sender whose profile the sender's owner can still write to (access.ts).
 *
 * Kept free of Node-only imports: the memory store (which the portal's signed-out mode runs in the browser) imports it.
 */

/**
 * The one public address people forward to (ADR-390 and its MUT-1257 amendment). It is on its own domain,
 * mtb3a.cloud, where Cloudflare Email Routing runs: the apex's mail is Microsoft 365's and must never be routed, and
 * Cloudflare cannot route a subdomain of it without enabling the apex.
 */
export const RECEIPTS_ADDRESS = 'receipts@mtb3a.cloud';

/**
 * The company's own mailbox (Microsoft 365, on the apex). A mailbox, not a served host: it doesn't move with a domain
 * change (no-hardcoded-hosts, MUT-326), so the apex is read from it rather than spelled.
 */
const COMPANY_MAILBOX = 'info@mtb3a.com';

const domainOf = (address: string) => address.slice(address.indexOf('@') + 1);

/** Our own mail domains: each one and every subdomain of it (the apex's mailboxes and notify., and the receipts domain). */
const OWN_DOMAINS = [domainOf(COMPANY_MAILBOX), domainOf(RECEIPTS_ADDRESS)] as const;

/** A verification link works for 72 hours (plan MUT-1072 AC9). */
export const SENDER_VERIFY_TTL_MS = 72 * 3_600_000;

/** Live (not DISABLED) senders one account may hold, the account email included (a data constant, AC8). */
export const SENDERS_PER_ACCOUNT_MAX = 10;

/**
 * AC11: adds per account per hour (a refused one counts too), and verification mails per address per day (the add's
 * own mail and every resend), on top of the mailer's per-recipient cap.
 */
export const SENDER_ADD_POLICY = { perUserPerHour: 5 } as const;
export const SENDER_VERIFY_MAIL_POLICY = { perAddressPerDay: 3 } as const;

/** Why a live sender stopped filing. NO_ACCESS: the owner lost the profile; READ_ONLY: they may only read it now.
 * REMOVED (MUT-2781): they were removed from it, so it waits for them to choose a profile for it, even if invited back. */
export const SENDER_DISABLED_REASONS = ['NO_ACCESS', 'READ_ONLY', 'REMOVED'] as const;
export type SenderDisabledReason = (typeof SENDER_DISABLED_REASONS)[number];

export const SENDER_STATUSES = ['PENDING', 'VERIFIED', 'DISABLED'] as const;
export type SenderStatus = (typeof SENDER_STATUSES)[number];

const GMAIL_DOMAINS: ReadonlySet<string> = new Set(['gmail.com', 'googlemail.com']);

/**
 * The address as the person typed it, tidied: NFKC, trimmed, lower-case (auth/users.ts `normalizeEmail`'s rule). What
 * the list shows and the verification mail is sent to.
 */
export function displaySenderEmail(raw: string): string {
  return raw.normalize('NFKC').trim().toLowerCase();
}

/**
 * The key one address is known by (spike-1068.md §4.1, §9): lower-case, and for Gmail without dots or a `+tag` in the
 * local part, googlemail.com read as gmail.com, because Gmail delivers all of those to one mailbox and signs the From
 * as typed. "One address belongs to one account" holds on this key, and the intake matches a From or a `+caf_`
 * forwarder by it. Other providers keep dots and `+tags`: they are not known to be the same mailbox.
 */
export function senderEmailKey(raw: string): string {
  const email = displaySenderEmail(raw);
  const at = email.lastIndexOf('@');
  if (at <= 0) return email;
  let local = email.slice(0, at);
  let domain = email.slice(at + 1);
  if (GMAIL_DOMAINS.has(domain)) {
    local = local.split('+')[0]!.replace(/\./g, '');
    domain = 'gmail.com';
  }
  return `${local}@${domain}`;
}

/** Never add the receipts address itself (a loop), nor any address on our own domain or its subdomains. */
export function isOwnAddress(raw: string): boolean {
  const email = displaySenderEmail(raw);
  return OWN_DOMAINS.some((domain) => email.endsWith(`@${domain}`) || email.endsWith(`.${domain}`));
}

export interface SenderStateInput {
  status: SenderStatus;
  tokenExpiresAt: Date | null;
}

/** How a sender is shown (copy deck §5): waiting for confirmation, the link expired, verified, or paused. */
export type SenderView = 'pending' | 'expired' | 'verified' | 'paused';

export function senderViewOf(sender: SenderStateInput, at: Date): SenderView {
  if (sender.status === 'VERIFIED') return 'verified';
  if (sender.status === 'DISABLED') return 'paused';
  return sender.tokenExpiresAt !== null && sender.tokenExpiresAt > at ? 'pending' : 'expired';
}

/** A PENDING sender's link still works. */
export function verifiable(sender: SenderStateInput, at: Date): boolean {
  return sender.status === 'PENDING' && sender.tokenExpiresAt !== null && sender.tokenExpiresAt > at;
}

/** The verification link: the token rides in the fragment, which browsers never send (MUT-559 D3). */
export function senderVerifyUrl(origin: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/verify-sender#t=${token}`;
}

/**
 * MUT-2781: what ending a membership does to the addresses that person sent the profile's receipts from. Someone else
 * removing them deletes the addresses. Leaving by themselves, or a removal the team made earlier and MTB3A only copies now,
 * keeps them paused (REMOVED), and being invited back never switches those on.
 */
export function addressesAfterRemoval(input: { userId: string; actorId: string | null; byTeam?: boolean | undefined }): 'delete' | 'pause' {
  return input.byTeam || input.actorId === input.userId ? 'pause' : 'delete';
}

/**
 * What a person's access to the sender's profile now means for a live sender: keep it as it is, or pause it. Pausing
 * never deletes: the person sees "Paused" and can point it at another profile (PATCH), or get access back, which a
 * later read restores (`restore`), unless they had been removed (REMOVED, MUT-2781).
 */
export type TargetAccess = 'write' | 'accountant' | 'read_only' | 'none';

export function reconcileOf(sender: { status: SenderStatus; disabledReason: SenderDisabledReason | null; verifiedAt: Date | null }, access: TargetAccess): { kind: 'keep' } | { kind: 'pause'; reason: SenderDisabledReason } | { kind: 'restore' } {
  const writable = access === 'write' || access === 'accountant';
  if (sender.status === 'DISABLED') {
    // Only a pause for access comes back on its own, and only a sender that was verified before it was paused.
    return writable && sender.disabledReason !== null && sender.disabledReason !== 'REMOVED' && sender.verifiedAt !== null ? { kind: 'restore' } : { kind: 'keep' };
  }
  if (writable) return { kind: 'keep' };
  return { kind: 'pause', reason: access === 'read_only' ? 'READ_ONLY' : 'NO_ACCESS' };
}
