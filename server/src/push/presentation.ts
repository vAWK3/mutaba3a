import type { PushKind } from './ports.js';

/**
 * MUT-2514 (ADR-772): how each push arrives. A person waiting (a message, a question, an approval, a request) makes a
 * sound; reminders, digests and news are silent. Every kind is listed: a new one does not compile until it is decided.
 */
export const PUSH_SOUND: Readonly<Record<PushKind, boolean>> = {
  accountant_message: true,
  accountant_thread_reply: true,
  document_inquiry: true,
  support_reply: true,
  /** To an operator: a person's message, a booked call, or a reply that is late. */
  support_alert: true,
  accountant_request: true,
  receipts_asked: true,
  document_request: true,
  document_sent_back: true,
  approvals_waiting: true,
  expense_decided: true,
  /** The operator's check, so it also checks the sound. */
  test: true,

  unclaimed_digest: false,
  daily_checkin: false,
  collections_due: false,
  tax_details_reminder: false,
  pilot_end: false,
  accountant_trial: false,
  business_paper_expiring: false,
  receipts_ready: false,
  claude_review: false,
  period_ready: false,
  accountant_accepted: false,
  accountant_request_accepted: false,
  form101_sent: false,
  quote_accepted: false,
  quote_changes_asked: false,
  member_joined: false,
  period_taken: false,
  payroll_hours_filed: false,
  document_request_answered: false,
  invoices_arrived: false,
};

/** The phone's Android channels: on Android the channel, not the message, decides the sound. */
export type PushChannel = 'people' | 'reminders';
export const pushChannelOf = (kind: PushKind): PushChannel => (PUSH_SOUND[kind] ? 'people' : 'reminders');

/**
 * Several of one kind about one profile are one notification. A kind with no profile goes by its conversation (two support
 * threads never hide each other), else by the kind alone. Ids only; at most 64 bytes (APNs' limit for a collapse id).
 */
export function pushGroupOf(kind: PushKind, data: Readonly<Record<string, string>>): string {
  const subject = data.profileId ?? data.threadId;
  return subject ? `${kind}:${subject}` : kind;
}
