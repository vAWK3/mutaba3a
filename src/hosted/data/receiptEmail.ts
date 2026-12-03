import type { ReceiptEmail, ReceiptEmailArrival, ReceiptEmailSender } from '../api/client';

/**
 * Receipts by email in the portal (MUT-1075, epic MUT-1067, layout B). The pure half: which state the strip is in
 * (UX §strip), what each address row says, and the small rules the drawer follows. Numbers come from the API; nothing
 * about a plan's limit lives here.
 */

/** At or above this share of the cap the count turns butter (copy deck: 80%). */
export const NEAR_CAP_SHARE = 0.8;

export type StripKind = 'card' | 'line' | 'near' | 'cap' | 'held' | 'gmail' | 'off';

export interface StripView {
  kind: StripKind;
  used: number;
  cap: number;
  /** Emails waiting for the 1st (outcome `held`). */
  held: number;
}

/**
 * Starter (`available: false`) has no strip: one settings row only. Priority: Gmail's request first (it needs the
 * person), then held mail, then the cap, then near the cap; the card shows until the first email arrives.
 */
export function stripViewOf(data: ReceiptEmail, arrivals: readonly ReceiptEmailArrival[]): StripView | null {
  if (!data.available) return null;
  const { used, cap } = data.month;
  const held = arrivals.filter((a) => a.outcome === 'held').length;
  const base = { used, cap, held };
  // MUT-1141: switched off for the account: one line, "Off"; the drawer holds the switch.
  if (!data.enabled) return { kind: 'off', ...base };
  if (data.gmailConfirmations.length > 0) return { kind: 'gmail', ...base };
  if (held > 0) return { kind: 'held', ...base };
  if (cap > 0 && used >= cap) return { kind: 'cap', ...base };
  // The card is the onboarding: until the first email arrives or the person dismisses it (on any device).
  if (data.lastReceivedAt === null && !data.introSeen) return { kind: 'card', ...base };
  if (cap > 0 && used >= cap * NEAR_CAP_SHARE) return { kind: 'near', ...base };
  return { kind: 'line', ...base };
}

/** The day a timestamp falls on in the viewer's own time zone, as `YYYY-MM-DD` (what `formatDay` takes). */
export function localDayOf(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export type SenderLine = 'verified' | 'pending' | 'expired' | 'paused';

/** Whether a sender can be resent a link: pending or expired, never the account email. */
export const canResend = (sender: ReceiptEmailSender): boolean => !sender.isAccountEmail && (sender.status === 'pending' || sender.status === 'expired');

/** Only your own rows and, for the owner, an accountant's can be removed; the account email never. */
export const canRemove = (sender: ReceiptEmailSender): boolean => !sender.isAccountEmail;

/** The address list: the account email first, then the rest as the server sent them (oldest first). */
export function orderedSenders(senders: readonly ReceiptEmailSender[]): ReceiptEmailSender[] {
  return [...senders].sort((a, b) => (a.isAccountEmail === b.isAccountEmail ? 0 : a.isAccountEmail ? -1 : 1));
}

/** The user's addresses count against `maxSenders`; the account email does not (the server's own count). */
export function atSenderLimit(senders: readonly ReceiptEmailSender[], maxSenders: number): boolean {
  return senders.filter((s) => s.mine && !s.isAccountEmail).length >= maxSenders;
}

/** A row's Recent-emails line is shown as the outcome; `not_a_purchase` and the rest keep their own word. */
export const arrivalOutcomeKey = (a: ReceiptEmailArrival): string => `hosted.emailIn.outcome.${a.outcome}`;
