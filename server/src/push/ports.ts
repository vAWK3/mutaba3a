import type { PushPlatform } from '../repositories/ports.js';
import type { PushChannel } from './presentation.js';

/**
 * MUT-780 (ADR-350): what a push is, and the one thing that delivers it. The production sender is FCM's
 * (push/fcm-sender.ts); tests use the fake. A direct APNs sender would implement the same interface.
 */
/**
 * MUT-981: `accountant_message` = a new message from the person's accountant (the deck line only, never its text or a name).
 * MUT-1215 (ADR-440): `pilot_end` = the pilot ends in N days (7 or 1 day stage); `data.stage` says which; a tap opens Billing.
 * MUT-1251: `test` = the operator's test push (`push:test`), one fixed line.
 */
/** MUT-1355: `accountant_trial`, the end of an after-pilot trial an accountant gave (vars.days: 1–3 before, 0 = it ended). */
/**
 * MUT-1374 (ADR-476): `support_alert` = to an operator's own devices: a P1 thread, or a reply close to or past its time
 * (`vars.stage` 0 = P1, 1 = due soon, 2 = late; MUT-1245: 3 = a call booked, 4 = a call in 30 minutes, 5 = a new thread that isn't P1; `vars.category` = the index in SUPPORT_CATEGORIES). `support_reply` = a staff
 * reply to the person (MUT-1463: sent beside the reply mail, for an account requester; `vars.category` = the index, `data.threadId`; never the reply text). Neither carries a message's text.
 */
/**
 * MUT-1732: `accountant_thread_reply` = a client wrote in a conversation, to the accountant (the deck line and, MUT-1815, the
 * client's name; never the text; `data.threadId`, `data.profileId`). The phone already accepts this kind (MUT-1713).
 * MUT-617 (phase 2, ADR-531): server events the phone cannot know offline. `receipts_ready` = the person's receipts were read and
 * wait for a check; to an owner: `accountant_accepted` (the accountant took the invite), `receipts_asked` (the accountant asked for
 * missing receipts); to an accountant: `period_ready` (a client sent a period ready for review). No names, counts or amounts (lock screen).
 * MUT-2001 (ADR-548): `accountant_request` = an accountant sent a connection request, to the person (`names.office`, `data.requestId`);
 * `accountant_request_accepted` = the person shared profiles, to the accountant (`names.client`, `data.profileId`). Never the request's note.
 * MUT-1995 (ADR-563): `form101_sent` = an employee sent Form 101, to each owner of the profile (the employee's first name in the line, `names.employee`;
 * `data` = ids only: `profileId`, `employeeId`, `versionId`).
 * MUT-2010: `quote_accepted` = a customer accepted a quote on its link, to each owner of the profile: the quote's number only
 * (`vars.number`), never the customer's name or an amount (ADR-352; ADR-548's names cover accountant pushes only). `data`:
 * `profileId`, `documentId`.
 * MUT-2572: `quote_changes_asked` = a customer asked for changes on a quote's link, to each owner: as `quote_accepted`, never the note.
 * MUT-2012: `business_paper_expiring` = a business paper expires in 30 or 7 days or lapsed today, to each owner: the paper's kind
 * only (`vars.kind` = its index in the pack, `vars.days`), never a number or a file name. `data`: `profileId`, `kind`.
 * MUT-2339: `collections_due` = collection reminders are due, the daily push: a count (`vars.count`), never a name or an
 * amount. `data`: `profileId`, `route` (Home with the item open).
 * MUT-1563: `document_inquiry` = the accountant asks about one record, or replies there (`vars.reply`), to the owner: the
 * office's name as the title and the record's kind with its date or number (`names`), `vars.count` questions as one; never an
 * amount, the supplier or the text. `data`: `threadId`, `profileId`, `subjectType`, `subjectId`, `count`.
 * MUT-2575: `payroll_hours_filed` = a client's month of hours arrived from their HR app, to the accountant: the client's name
 * (`names.client`, ADR-548) and the month (`vars.year`, `vars.month`); never an employee, a figure or that something changed.
 * `data`: `profileId`, `month` (YYYY-MM).
 * MUT-1391: `claude_review` = what the person's own agent sent waits for them, unopened for 15 minutes: how many lines
 * (`vars.count`), never a vendor or an amount. `data`: `reviewId`, `profileId`, `route` (To review with the item open).
 */
export type PushKind = 'unclaimed_digest' | 'daily_checkin' | 'accountant_message' | 'accountant_thread_reply' | 'document_inquiry' | 'pilot_end' | 'accountant_trial' | 'support_alert' | 'support_reply' | 'receipts_ready' | 'accountant_accepted' | 'accountant_request' | 'accountant_request_accepted' | 'receipts_asked' | 'period_ready' | 'form101_sent' | 'tax_details_reminder' | 'quote_accepted' | 'quote_changes_asked' | 'business_paper_expiring' | 'collections_due' | 'claude_review' | 'approvals_waiting' | 'expense_decided' | 'member_joined' | 'period_taken' | 'invoices_arrived' | 'document_request' | 'document_sent_back' | 'payroll_hours_filed' | 'document_request_answered' | 'test';


/**
 * MUT-2525 (ADR-767): `approvals_waiting` = expenses wait for the person's approval (`vars.count`); `expense_decided` = the
 * person's expense was approved (`vars.count`, several within 15 minutes are one) or sent back (`vars.returned` = 1). Never an
 * amount, a supplier, a name or the reason. `data`: `profileId`, and `expenseId` when it is one.
 */

/**
 * MUT-2523 (ADR-781): `invoices_arrived` = invoice copies came in by email, to each owner: how many (`vars.count`, those of the
 * last 15 minutes), never a supplier or an amount. `data`: `profileId`.
 */

/**
 * MUT-2687 (ADR-801): `document_request` = an accountant's office asks the client for documents, or reminds them (`vars.reminder` = 1);
 * `document_sent_back` = the office needs one again. To each owner: the office's name as the title (`names.office`), never a
 * document's name or the reason. `data`: `requestId`, `profileId`.
 */

/**
 * MUT-2696 (ADR-817): `document_request_answered` = everything an accountant asked a client for arrived, or it was declined
 * (`vars.declined` = 1), once, to the person who asked: the client's name as the title (`names.client`), never a document's
 * name or the reason. `data`: `requestId`, `profileId`.
 */

/** What a feature asks for; the words are chosen per person's locale by push/messages.ts. */
export interface PushRequest {
  kind: PushKind;
  /** Numbers the copy uses; never a name or an address. */
  vars: Readonly<Record<string, number>>;
  /**
   * MUT-1853 (Basel, 2026-12-12, with the reversal of ADR-352 for MUT-1814/1815): the names a kind's copy may print, for
   * the kinds Basel allowed only (`tax_details_reminder`: the profile's name; MUT-1815 `accountant_message` and
   * `accountant_thread_reply`: `sender`, the other side's name). Never an address or an amount.
   */
  names?: Readonly<Record<string, string>>;
  /** Handed to the app on a tap. Strings only (FCM data). `kind` is added by the service. */
  data: Readonly<Record<string, string>>;
  /**
   * MUT-1247 (ADR-441): the catalog moment this push is (`push.daily_checkin`, `push.accountant_message`). Given, a push
   * that reached a phone is one `sent` row (channel `push_server`) in the moments ledger and spends the push budget.
   * Left out, the push is not a moment (a billing notice, the unclaimed digest, the operator's test) and writes no row.
   */
  momentId?: string;
  /**
   * What makes this send unique for the person: the local day of a daily push, a message id. Hashed with the moment and
   * the person into the row's `clientEventId`, so a re-run of the same send lands once. Default: today (UTC).
   */
  eventKey?: string;
  /**
   * MUT-1984 (ADR-559): pushes with the same key replace each other on the phone (FCM `collapse_key` and the Android
   * notification `tag`, APNs `apns-collapse-id`): quick follow-ups in one conversation are one notification that updates
   * in place. A key is opaque (an id), at most 64 bytes; never a name or text. MUT-2514: left out, the key is the kind and
   * the profile (`pushGroupOf`); a push that must stay its own names its own key.
   */
  collapseKey?: string;
  /** MUT-2525: a colleague is waiting: its ledger row is marked `work`, which the push budget does not count. */
  work?: boolean;
}

export interface PushDelivery {
  platform: PushPlatform;
  token: string;
  title: string;
  body: string;
  data: Readonly<Record<string, string>>;
  /** MUT-1984: see PushRequest.collapseKey. */
  collapseKey?: string;
  /** MUT-2514: whether an iPhone plays the sound (`PUSH_SOUND`). */
  sound: boolean;
  /** MUT-2514: iOS `thread-id`: notifications of one kind and profile stack together. */
  threadId: string;
  /** MUT-2514: the Android channel; absent for a phone that has not said it has the channels. */
  channel?: PushChannel;
}

/** `invalid_token`: the platform says this token is gone for good (uninstalled, rotated): drop it. */
export type PushOutcome = 'sent' | 'invalid_token' | 'failed';

/**
 * MUT-1251: the outcome and, when it was not sent, the platform's own error code (FCM's `errorCode` or `status`, e.g.
 * `UNREGISTERED`, `PERMISSION_DENIED`; `HTTP_<status>` when the answer named none). Never carries the token.
 */
export interface PushSendResult {
  outcome: PushOutcome;
  errorCode?: string;
}

export interface PushSender {
  send(delivery: PushDelivery): Promise<PushSendResult>;
}
