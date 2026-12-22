/**
 * MUT-1073 (plan "outcomes", ticket AC8): the closed vocabulary of what happened to an inbound email.
 *
 * Stored on an `inbound_emails` row (only for a verified sender's mail, ticket AC10):
 *   RECEIVED            being filed (a task in flight; a retried task picks it up)
 *   FILED               its receipts are in To review (shown as "To review", never "Filed": that word means approved)
 *   DUPLICATE           every receipt in it is already in the profile (same bytes within 90 days)
 *   OVER_CAP            held: kept with its .eml up to 31 days, filed on the 1st or after an upgrade
 *   EXPIRED             held past 31 days; its .eml is deleted
 *   NOT_A_PURCHASE      reserved for MUT-1074 (shipping, delivery, cancel)
 *   GMAIL_CONFIRMATION  MUT-1088: Gmail's forwarding confirmation for a verified sender, its link sealed, kept 7 days
 *   NO_RECEIPT          nothing in it to file (no attachment and no body)
 *
 * Counted in the log line only, never stored (no row, no .eml): NO_PLAN, UNKNOWN_SENDER, SPOOFED, AUTO_UNATTRIBUTABLE,
 * NOT_ADDRESSED (a sender's mail not addressed to us under its signature), REFUSED (not via Cloudflare / not our
 * address), UNREADABLE (the stored .eml is gone or unparseable), TURNED_OFF (MUT-1141: the account switched receipts by
 * email off; the mail is refused like an unknown sender's).
 */

export const STORED_OUTCOMES = ['RECEIVED', 'FILED', 'DUPLICATE', 'OVER_CAP', 'EXPIRED', 'NOT_A_PURCHASE', 'GMAIL_CONFIRMATION', 'NO_RECEIPT'] as const;
export type StoredOutcome = (typeof STORED_OUTCOMES)[number];

export const COUNTED_OUTCOMES = ['NO_PLAN', 'UNKNOWN_SENDER', 'SPOOFED', 'AUTO_UNATTRIBUTABLE', 'NOT_ADDRESSED', 'REFUSED', 'UNREADABLE', 'TURNED_OFF'] as const;
export type CountedOutcome = (typeof COUNTED_OUTCOMES)[number];

export type InboundOutcome = Exclude<StoredOutcome, 'RECEIVED'> | CountedOutcome;

export const INBOUND_MODES = ['MANUAL', 'AUTO'] as const;
export type InboundMode = (typeof INBOUND_MODES)[number];

/** A held email files itself within this long, else it expires (Basel, 2026-12-02). */
export const HOLD_DAYS = 31;
/** Outcome-only rows (no receipt points at them) are kept this long for Recent emails. */
export const OUTCOME_ROW_DAYS = 30;
/** Same bytes already in the profile within this window = a duplicate. */
export const DUPLICATE_WINDOW_DAYS = 90;
/** Recent emails shows at most this many. */
export const ARRIVALS_LIMIT = 20;

/**
 * The one log line (ticket AC8, plan D9): `receipt_email_received {outcome, mode, attachments, receipts}`. Codes and
 * counts only: never an address, a subject, a filename or a body. A Cloud Monitoring log-based metric counts `outcome`.
 */
export interface ReceivedLine {
  event: 'receipt_email_received';
  outcome: Lowercase<InboundOutcome>;
  mode: Lowercase<InboundMode> | null;
  attachments: number;
  receipts: number;
  reason?: string;
  /** Header names (never values) the sender's aligned DKIM signature covers: tells which provider signs what. */
  signed?: string[] | undefined;
}

export function receivedLine(outcome: InboundOutcome, facts: { mode?: InboundMode | null; attachments?: number; receipts?: number; reason?: string; signed?: string[] | undefined } = {}): ReceivedLine {
  return {
    event: 'receipt_email_received',
    outcome: outcome.toLowerCase() as Lowercase<InboundOutcome>,
    mode: facts.mode ? (facts.mode.toLowerCase() as Lowercase<InboundMode>) : null,
    attachments: facts.attachments ?? 0,
    receipts: facts.receipts ?? 0,
    ...(facts.reason ? { reason: facts.reason } : {}),
    ...(facts.signed ? { signed: facts.signed } : {}),
  };
}

/** Storage keys. The quarantine copy lives until the task ends; the kept original under the profile (purged with it). */
export const inboundQuarantineKey = (id: string): string => `inbound/quarantine/${id}.eml`;
export const inboundEnvelopeKey = (id: string): string => `inbound/quarantine/${id}.json`;
export const inboundOriginalKey = (organizationId: string, id: string): string => `org/${organizationId}/inbound-emails/${id}.eml`;
