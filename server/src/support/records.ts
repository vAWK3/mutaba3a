import type { AttachmentStatus } from '../attachments/rules.js';
import type { ClaimedInquiry, JsonObject, ScanState, UsageStamp, UserLocale } from '../repositories/ports.js';
import type { SupportPriorityLevel } from './clock.js';
import type { SupportCategory } from './priority.js';
import type { SupportSettingsRecord } from './settings.js';

/** MUT-1240 (epic MUT-1238, ADR-470): the support desk's records and its repository port (memory and Postgres). */
export type SupportStatus = 'open' | 'waiting_on_person' | 'closed';
export type SupportOutcome = 'product_fix' | 'guide' | 'answer';
export type SupportChannel = 'web' | 'ios' | 'android' | 'email';
/** MUT-1711 (ADR-508): `accountant` writes in an `accountant` thread; `card` is reserved for MUT-1426 (never written yet). */
export type SupportAuthorKind = 'person' | 'staff' | 'system' | 'accountant';
export type SupportMessageKind = 'message' | 'reply' | 'note' | 'card';
/**
 * MUT-1711 (ADR-508): what a thread is. The desk is `support` only; `review` (MUT-2257, ADR-661) is the review desk's
 * (reviews/records.ts, no profile); the others are a profile's conversations.
 */
export type SupportThreadKind = 'support' | 'accountant' | 'document_inquiry' | 'access_request' | 'review';
export type ConversationKind = Exclude<SupportThreadKind, 'support' | 'review'>;

export const SUPPORT_STATUSES = ['open', 'waiting_on_person', 'closed'] as const satisfies readonly SupportStatus[];
export const SUPPORT_OUTCOMES = ['product_fix', 'guide', 'answer'] as const satisfies readonly SupportOutcome[];
export const SUPPORT_CHANNELS = ['web', 'ios', 'android', 'email'] as const satisfies readonly SupportChannel[];

export interface SupportThreadRecord {
  id: string;
  userId: string | null;
  organizationId: string | null;
  requesterEmail: string | null;
  locale: UserLocale;
  category: SupportCategory;
  priority: SupportPriorityLevel;
  status: SupportStatus;
  outcome: SupportOutcome | null;
  ownerId: string | null;
  channel: SupportChannel;
  context: JsonObject | null;
  replyBy: Date;
  firstReplyAt: Date | null;
  lastMessageAt: Date;
  personSeenAt: Date | null;
  nudgedAt: Date | null;
  lateNudgedAt: Date | null;
  incidentLink: string | null;
  /** MUT-1242 (ADR-477): the SHA-256 of the reply token the latest staff reply mail carries; null = none valid. */
  replyTokenHash: string | null;
  /** MUT-1242: opened by mail whose From did not match the thread its token belongs to. */
  unverifiedSender: boolean;
  closedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SupportMessageRecord {
  id: string;
  threadId: string;
  authorKind: SupportAuthorKind;
  authorUserId: string | null;
  kind: SupportMessageKind;
  body: string;
  draftUsed: boolean;
  /** MUT-1242: the Message-ID of the mail it came from (unique); null for everything written in the app. */
  externalId: string | null;
  /** MUT-1711: the accountant's name when they wrote it (an `accountant` author); null otherwise. */
  authorName: string | null;
  /** MUT-1711: the accountant's send (broadcast) that wrote it; null for a message written in the thread. */
  sendId: string | null;
  /** MUT-1563 (ADR-747), in a document inquiry: the reasons it added, the client's one-tap answer, the receipt its file became. */
  reasons?: InquiryReason[];
  answerCode?: InquiryAnswer | null;
  filedReceiptId?: string | null;
  createdAt: Date;
}

/**
 * MUT-1711 (ADR-508): a non-support thread: a profile's conversation (with its accountant, about a document, or an access
 * request). It belongs to the profile (`organizationId`, every owner reads it) and to `counterpartyUserId` (the accountant,
 * null once their account is gone: read-only). It has no reply-by, priority, owner or outcome: the desk never sees it.
 */
export interface ConversationThreadRecord {
  id: string;
  kind: ConversationKind;
  organizationId: string;
  counterpartyUserId: string | null;
  subjectType: string | null;
  subjectId: string | null;
  parentThreadId: string | null;
  /** MUT-1563 (ADR-747): a document inquiry's; null and empty on the other kinds. */
  closedAt: Date | null;
  closedByUserId: string | null;
  reasons: InquiryReason[];
  subjectLabel: InquiryLabel | null;
  locale: UserLocale;
  channel: SupportChannel;
  lastMessageAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

/** MUT-1563 (ADR-747): what a document inquiry can be about; `income_entry` is a Received (a payment). */
export const INQUIRY_SUBJECT_TYPES = ['expense', 'issued_document', 'external_invoice', 'income_entry'] as const;
export type InquirySubjectType = (typeof INQUIRY_SUBJECT_TYPES)[number];
/** The accountant's reason chips; the label follows the record's kind, in the apps. `wrong_category` is an expense's only. */
export const INQUIRY_REASONS = ['missing_receipt', 'unclear_amount', 'wrong_category', 'unknown_counterparty'] as const;
export type InquiryReason = (typeof INQUIRY_REASONS)[number];
/** The client's one-tap answers. */
export const INQUIRY_ANSWERS = ['no_receipt'] as const;
export type InquiryAnswer = (typeof INQUIRY_ANSWERS)[number];
/** Derived, never stored: closed, else answered (the client wrote last), else open. */
export type InquiryState = 'open' | 'answered' | 'closed';

export interface InquirySubject {
  type: InquirySubjectType;
  id: string;
}

/** The record as it was when first asked about, so the thread reads well once it changes or goes. Never an amount. */
export interface InquiryLabel {
  /** `expense`, `income`, or the document's type (`TAX_INVOICE`…). */
  kind: string;
  date: string;
  party: string | null;
  number: string | null;
  /** It had a file then: `missing_receipt` reads «unclear» instead of «missing». */
  hasFile: boolean;
}

export interface OpenInquiryInput {
  organizationId: string;
  accountantUserId: string;
  accountantName: string;
  subject: InquirySubject;
  label: InquiryLabel;
  reasons: readonly InquiryReason[];
  body: string;
  locale: UserLocale;
  channel: SupportChannel;
  /** The monthly budget it shares with the accountant's sends (ACCT_MESSAGES): counted in the same transaction. */
  usage: { stamp: UsageStamp; cap: number | null; monthFrom: Date; monthTo: Date };
  at: Date;
}

export type OpenInquiryResult =
  | { kind: 'opened'; thread: ConversationThreadRecord; message: SupportMessageRecord }
  /** One is open on this record already (found first, or a race lost): the caller writes in it instead. */
  | { kind: 'exists'; thread: ConversationThreadRecord }
  | { kind: 'over_cap'; used: number; cap: number };

/** MUT-1563: the question a message is in, for its push and mail; null for any other thread. */
export function claimedInquiryOf(thread: Pick<ConversationThreadRecord, 'kind' | 'subjectType' | 'subjectId' | 'subjectLabel' | 'reasons' | 'closedAt' | 'createdAt'>, message: Pick<SupportMessageRecord, 'reasons' | 'createdAt'>): ClaimedInquiry | null {
  if (thread.kind !== 'document_inquiry' || !thread.subjectType || !thread.subjectId || !thread.subjectLabel) return null;
  const own = message.reasons ?? [];
  return { subjectType: thread.subjectType, subjectId: thread.subjectId, label: thread.subjectLabel, reasons: own.length ? own : thread.reasons, asks: own.length > 0 || message.createdAt.getTime() === thread.createdAt.getTime(), closed: thread.closedAt !== null };
}

/** The inquiry was closed before this message: nothing was written. */
export class InquiryClosed extends Error {
  constructor() {
    super('This question is closed');
    this.name = 'InquiryClosed';
  }
}

export const inquiryKey = (subject: InquirySubject): string => `${subject.type}:${subject.id}`;

export interface NewConversationThread {
  kind: ConversationKind;
  organizationId: string;
  counterpartyUserId: string | null;
  subjectType?: string | null;
  subjectId?: string | null;
  parentThreadId?: string | null;
  locale: UserLocale;
  channel: SupportChannel;
  at: Date;
}

/**
 * MUT-1714 (ADR-508 amendment): the file on a conversation message. One per message (`messageId`, null until sent). The
 * name is personal data: it is never logged and never in an audit row.
 */
export interface SupportMessageFileRecord extends ScanState {
  id: string;
  threadId: string;
  organizationId: string;
  messageId: string | null;
  uploadedByUserId: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  status: AttachmentStatus;
  createdAt: Date;
  completedAt: Date | null;
}

export interface NewSupportMessageFile {
  id: string;
  threadId: string;
  organizationId: string;
  uploadedByUserId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  at: Date;
  /**
   * MUT-1999: set when the object was copied from a stored file the scan already found clean (a document already in
   * MTB3A): the row starts READY and CLEAN with the source's verdict, so no scan runs again. Absent: PENDING_UPLOAD.
   */
  copied?: { generation: string | null; scannedAt: Date | null; scanEngine: string | null };
}

/** MUT-1714: the file named on a message is not one this person uploaded to this thread and left unsent (the write is rolled back). */
export class ThreadFileUnavailable extends Error {
  constructor() {
    super('The file cannot be attached to this message');
    this.name = 'ThreadFileUnavailable';
  }
}

/** MUT-1711: a conversation message with its thread (the old client routes read these: GET /v1/me/accountant-messages). */
/** MUT-2043: a thread with unread messages, for the business Home (no message text). */
export interface UnreadThreadRow {
  threadId: string;
  kind: ConversationKind;
  unread: number;
  latestAt: Date;
  latestAuthorName: string | null;
}

export interface ConversationMessageRow {
  message: SupportMessageRecord;
  thread: ConversationThreadRecord;
}

/** MUT-1711: one row of the accountant's inbox: the thread, and whether the client side wrote after the accountant's last read. */
export interface AccountantInboxRow {
  thread: ConversationThreadRecord;
  unread: boolean;
  /** MUT-1732: the profile's name, read in the same query (no read per row). */
  profileName: string;
  /** MUT-1732: who wrote the thread's last message (`accountant` = waiting on the client); `client` for a thread with none yet. */
  lastFrom: 'client' | 'accountant';
}

/** MUT-1711: a message of the accountant's conversations, for the cadence of conversation-starting messages (no text). */
export interface ConversationLogRow {
  threadId: string;
  organizationId: string;
  authorKind: SupportAuthorKind;
  sendId: string | null;
  createdAt: Date;
}

export type NewSupportThread = Omit<SupportThreadRecord, 'id' | 'updatedAt' | 'firstReplyAt' | 'personSeenAt' | 'nudgedAt' | 'lateNudgedAt' | 'closedAt' | 'outcome' | 'ownerId' | 'status' | 'replyTokenHash' | 'unverifiedSender'> & { unverifiedSender?: boolean };
export type NewSupportMessage = Omit<SupportMessageRecord, 'id' | 'threadId' | 'externalId' | 'authorName' | 'sendId'> & { externalId?: string | null; authorName?: string | null; sendId?: string | null };

/** The thread fields a write may change (absent = unchanged; null = cleared). */
export type SupportThreadPatch = Partial<Pick<SupportThreadRecord, 'status' | 'outcome' | 'ownerId' | 'priority' | 'replyBy' | 'firstReplyAt' | 'lastMessageAt' | 'personSeenAt' | 'nudgedAt' | 'lateNudgedAt' | 'closedAt' | 'replyTokenHash'>>;

export interface SupportQueueFilter {
  /** Only threads this operator owns. */
  ownerId?: string;
  unassigned?: boolean;
  priority?: SupportPriorityLevel;
  statuses: readonly SupportStatus[];
  limit: number;
  /** Keyset: the last row of the previous page (reply-by ascending, then id). */
  after: { replyBy: Date; id: string } | null;
}

export interface SupportSavedReplyRecord {
  id: string;
  title: string;
  body: Partial<Record<UserLocale, string>>;
  createdAt: Date;
  updatedAt: Date;
}

export interface SupportStaffName {
  userId: string;
  supportName: string | null;
  displayName: string;
  email: string;
}

/** MUT-1374: an operator the desk's alerts reach (an ACTIVE account with the operator mark). */
export interface SupportOperator {
  userId: string;
  email: string;
  locale: UserLocale;
}

export type SupportNudgeStage = 'due_soon' | 'late';

/**
 * MUT-1246 (ADR-478): what the support numbers read: dates, priorities and counts. No id, no text, no address, no name.
 * `opened` = threads created in the range; `closedOutcomes` = the outcome of each thread closed in it; `staffReplies` =
 * the staff `reply` messages (never a note) written in it.
 */
export interface SupportMetricThread {
  createdAt: Date;
  channel: SupportChannel;
  category: SupportCategory;
  priority: SupportPriorityLevel;
  replyBy: Date;
  firstReplyAt: Date | null;
}
export interface SupportMetricRows {
  opened: SupportMetricThread[];
  closedOutcomes: SupportOutcome[];
  staffReplies: number;
}

export type SupportSettingsInput = Omit<SupportSettingsRecord, 'updatedAt'>;

/**
 * MUT-1245 (S6, ADR-500): a call offered on a thread. `online` = a Google appointment link the person books on Google's
 * page (staff then record the booked time); `callback` = 1-3 times staff picked, the person taps one and confirms a phone
 * (the pick is the booking); `onsite` = a quote (minor units and currency, ADR-004), a staff note only, never shown to the
 * person. The offer itself is an ordinary staff reply (or, on-site, a note) whose text says it all: `messageId` links it.
 */
export type SupportCallKind = 'online' | 'callback' | 'onsite';
export type SupportCallStatus = 'offered' | 'booked' | 'held' | 'no_show' | 'cancelled';
export type SupportCallOutcome = 'held' | 'no_show' | 'cancelled';
export const SUPPORT_CALL_KINDS = ['online', 'callback', 'onsite'] as const satisfies readonly SupportCallKind[];
export const SUPPORT_CALL_STATUSES = ['offered', 'booked', 'held', 'no_show', 'cancelled'] as const satisfies readonly SupportCallStatus[];
export const SUPPORT_CALL_OUTCOMES = ['held', 'no_show', 'cancelled'] as const satisfies readonly SupportCallOutcome[];

export interface SupportCallRecord {
  id: string;
  threadId: string;
  messageId: string | null;
  kind: SupportCallKind;
  status: SupportCallStatus;
  link: string | null;
  /** Callback: the 1-3 times offered, ascending. Empty for the other kinds. */
  slots: Date[];
  pickedAt: Date | null;
  /** The booked time: the person's pick (callback) or what staff recorded (online). */
  slotAt: Date | null;
  /** Callback: the E.164 number the person confirmed. Personal data: never logged, never in a mail, a push or an event. */
  phone: string | null;
  quoteMinor: number | null;
  quoteCurrency: string | null;
  outcomeNote: string | null;
  /** Offered past the plan's allowance (audited `support.call.exception`); never counted against it. */
  exception: boolean;
  offeredByUserId: string | null;
  /** When the sweep sent the 30-minute reminder (once). */
  remindedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type NewSupportCall = Pick<SupportCallRecord, 'kind' | 'link' | 'slots' | 'quoteMinor' | 'quoteCurrency' | 'exception' | 'offeredByUserId' | 'createdAt'>;
export type SupportCallPatch = Partial<Pick<SupportCallRecord, 'status' | 'pickedAt' | 'slotAt' | 'phone' | 'outcomeNote' | 'remindedAt'>>;

export interface SupportRepository {
  createThread(input: { thread: NewSupportThread; message: NewSupportMessage }): Promise<{ thread: SupportThreadRecord; message: SupportMessageRecord }>;
  getThread(id: string): Promise<SupportThreadRecord | null>;
  /** A person's own threads, latest message first; keyset after (lastMessageAt, id). */
  listMine(input: { userId: string; limit: number; after: { lastMessageAt: Date; id: string } | null }): Promise<SupportThreadRecord[]>;
  /** MUT-1464 (ADR-479): true when any of the person's threads has a staff `reply` (never a note) after their last `personSeenAt`: one query. */
  hasUnreadReply(userId: string): Promise<boolean>;
  /** The staff queue: reply-by ascending, then id. */
  queue(filter: SupportQueueFilter): Promise<SupportThreadRecord[]>;
  /** Oldest first. Without `includeNotes`, staff notes are left out (the person's view). */
  messages(threadId: string, options: { includeNotes: boolean }): Promise<SupportMessageRecord[]>;
  /** One transaction: the message and the thread's patch, together. Null when the thread is gone. */
  appendMessage(input: { threadId: string; message: NewSupportMessage; patch: SupportThreadPatch }): Promise<{ thread: SupportThreadRecord; message: SupportMessageRecord } | null>;
  updateThread(id: string, patch: SupportThreadPatch, at: Date): Promise<SupportThreadRecord | null>;
  /** Claims the hour's audited read (plan D4): true when this operator had no claimed read of the thread since `since`. */
  claimView(input: { threadId: string; operatorUserId: string; at: Date; since: Date }): Promise<boolean>;
  settings(): Promise<SupportSettingsRecord>;
  saveSettings(input: SupportSettingsInput, at: Date): Promise<SupportSettingsRecord>;
  savedReplies(): Promise<SupportSavedReplyRecord[]>;
  createSavedReply(input: { title: string; body: Partial<Record<UserLocale, string>>; at: Date }): Promise<SupportSavedReplyRecord>;
  deleteSavedReply(id: string): Promise<boolean>;
  /** The names staff replies show (plan D2). Unknown ids are left out. */
  staffNames(userIds: readonly string[]): Promise<SupportStaffName[]>;
  setSupportName(userId: string, name: string | null): Promise<void>;
  /** MUT-1374: who the P1 alerts and unowned nudges go to. Sorted by email. */
  operators(): Promise<SupportOperator[]>;
  /** MUT-1374: open threads not yet nudged at one of the two stages (the sweep decides which, by the clock). */
  nudgeCandidates(): Promise<SupportThreadRecord[]>;
  /**
   * MUT-1374: marks the stage's nudge sent, once: true for the one caller that found it unmarked on a still-open thread
   * (`nudged_at`, `late_nudged_at`; a late claim also sets `nudged_at` when it was empty, so a late thread never gets a
   * due-soon nudge after). Two overlapping runs never both nudge.
   */
  claimNudge(input: { threadId: string; stage: SupportNudgeStage; at: Date }): Promise<boolean>;
  /** MUT-1242: the thread whose latest staff reply mail carries the token with this SHA-256, or null. */
  byReplyTokenHash(hash: string): Promise<SupportThreadRecord | null>;
  /** MUT-1242: whether a message from this Message-ID is already stored. */
  externalIdSeen(externalId: string): Promise<boolean>;
  /** MUT-1246: the support numbers' rows for the instants [from, to). */
  metricRows(range: { from: Date; to: Date }): Promise<SupportMetricRows>;
  /** MUT-1374: deletes the threads whose last message is older than `cutoff` (strictly), with their messages. Returns the count. */
  purgeBefore(cutoff: Date): Promise<number>;
  /** MUT-1245: one transaction: the offer's message (a reply, or a note for on-site), the thread's patch and the call. Null when the thread is gone. */
  offerCall(input: { threadId: string; message: NewSupportMessage; patch: SupportThreadPatch; call: NewSupportCall }): Promise<{ thread: SupportThreadRecord; message: SupportMessageRecord; call: SupportCallRecord } | null>;
  getCall(id: string): Promise<SupportCallRecord | null>;
  /** A thread's calls, oldest first. */
  callsOf(threadId: string): Promise<SupportCallRecord[]>;
  /** Changes a call only while its status is one of `from` (so two picks never both book it). Null when it isn't. */
  updateCall(id: string, patch: SupportCallPatch, input: { at: Date; from: readonly SupportCallStatus[] }): Promise<SupportCallRecord | null>;
  /** The allowance count: online and callback offers on the person's threads created in [from, to), not cancelled, not exceptions. */
  countCallsOffered(input: { userId: string; from: Date; to: Date }): Promise<number>;
  /** Booked calls with no reminder yet whose time is in [from, to]. */
  callReminderCandidates(input: { from: Date; to: Date }): Promise<SupportCallRecord[]>;
  /** Marks the reminder sent, once: true for the one caller that found it unmarked on a still-booked call. */
  claimCallReminder(input: { callId: string; at: Date }): Promise<boolean>;

  // ---- MUT-1711 (ADR-508): conversations (every kind but `support`; the desk's methods above never return one) ----

  /** A new conversation of any non-support kind (an `accountant` one goes through `pairThread`). */
  createConversation(input: NewConversationThread): Promise<ConversationThreadRecord>;
  /**
   * MUT-1563 (ADR-747): a new inquiry with its first message, counted on ACCT_MESSAGES (used + the month's scheduled sends
   * + 1 <= cap) in one transaction. One open per record: `exists` answers the open one, having written nothing.
   */
  openInquiry(input: OpenInquiryInput): Promise<OpenInquiryResult>;
  /** Adds to an inquiry's reasons (a union); the message that adds them carries its own. */
  addInquiryReasons(threadId: string, reasons: readonly InquiryReason[]): Promise<void>;
  /** Null when it was closed already (or is not an inquiry). */
  closeInquiry(input: { threadId: string; userId: string; at: Date }): Promise<ConversationThreadRecord | null>;
  /** Every inquiry about one record, newest first. */
  inquiriesOf(organizationId: string, subject: InquirySubject): Promise<ConversationThreadRecord[]>;
  /** The open inquiry of each of these records, by `inquiryKey`, in one query; a record with none is absent. */
  openInquiriesFor(organizationId: string, subjects: readonly InquirySubject[]): Promise<Map<string, { threadId: string; state: Exclude<InquiryState, 'closed'> }>>;
  /** The one `accountant` thread of a profile and an accountant: found, or made (a race on the unique index reads it again). */
  pairThread(input: { organizationId: string; counterpartyUserId: string; locale: UserLocale; channel: SupportChannel; at: Date }): Promise<{ thread: ConversationThreadRecord; created: boolean }>;
  /** A conversation by id; null for a support thread or none. */
  getConversation(id: string): Promise<ConversationThreadRecord | null>;
  /** A profile's conversations, latest message first; keyset after (lastMessageAt, id). */
  listForProfile(input: { /** MUT-1563: absent = every conversation kind. */ kinds?: readonly ConversationKind[]; organizationId: string; limit: number; after: { lastMessageAt: Date; id: string } | null }): Promise<ConversationThreadRecord[]>;
  /**
   * The accountant's inbox: their `accountant` threads on these profiles (the caller passes the readable ones, from the
   * grants), unread first (a client message after the accountant's last read), then latest message, then id; keyset.
   * MUT-1732: each row carries the profile's name and who wrote last, so a page is a fixed number of queries.
   */
  listForAccountant(input: { /** MUT-1563: absent = `accountant` only. */ kinds?: readonly ConversationKind[]; accountantUserId: string; organizationIds: readonly string[]; limit: number; after: { unread: boolean; lastMessageAt: Date; id: string } | null }): Promise<AccountantInboxRow[]>;
  /** One transaction: the message (with its id when given), the thread's last-message time, and the writer's read. Null when the thread is gone. */
  appendConversationMessage(input: { threadId: string; message: NewSupportMessage & { id?: string }; writerUserId: string | null; fileId?: string | undefined }): Promise<{ thread: ConversationThreadRecord; message: SupportMessageRecord } | null>;
  /** Moves this person's read of the thread forward to `at` (never back). */
  markRead(input: { threadId: string; userId: string; at: Date }): Promise<void>;
  /** This person's reads of these threads. */
  readsOf(userId: string, threadIds: readonly string[]): Promise<Map<string, Date>>;
  /** Per profile, the messages by `authorKinds` in its `accountant` threads after this person's read (0s left out). */
  unreadByProfile(input: { /** MUT-1563: absent = `accountant` only. */ kinds?: readonly ConversationKind[]; userId: string; organizationIds: readonly string[]; authorKinds: readonly SupportAuthorKind[] }): Promise<Array<{ organizationId: string; count: number }>>;
  /**
   * MUT-2043 (ADR-630): the threads of `kinds` on one profile with messages by `authorKinds` after this person's read,
   * newest unread first: how many, when the newest came and who wrote it. The business Home's Accountant section.
   */
  unreadThreadsOf(input: { userId: string; organizationId: string; kinds: readonly ConversationKind[]; authorKinds: readonly SupportAuthorKind[] }): Promise<UnreadThreadRow[]>;
  /** The accountant-written messages of these profiles' `accountant` threads, newest first; keyset before (createdAt, id). */
  accountantMessagesOf(input: { organizationIds: readonly string[]; limit: number; before: { createdAt: Date; id: string } | null }): Promise<ConversationMessageRow[]>;
  /** One conversation message with its thread; null for a support message or none. */
  getConversationMessage(id: string): Promise<ConversationMessageRow | null>;
  /**
   * The cadence's log: the messages of the accountant's `accountant` threads written since `since`, plus each thread's
   * last message before it, oldest first. No text.
   */
  accountantConversationLog(input: { accountantUserId: string; since: Date }): Promise<ConversationLogRow[]>;

  // ---- MUT-1714 (ADR-508 amendment): the file on a message ----

  /** A PENDING_UPLOAD file in this thread (its key is the caller's: `threadFileStorageKey`). */
  startThreadFile(input: NewSupportMessageFile): Promise<SupportMessageFileRecord>;
  /** One file by id (any thread: the caller checks `threadId`); null when none. */
  getThreadFile(id: string): Promise<SupportMessageFileRecord | null>;
  /**
   * PENDING_UPLOAD to READY with the verified object's generation, the scan clock started. Idempotent once READY. Null
   * when the file is not in this thread.
   */
  completeThreadFile(input: { threadId: string; id: string; generation: string | null; at: Date }): Promise<SupportMessageFileRecord | null>;
  /** The files on this thread's messages, by message id. */
  threadFilesOf(threadId: string): Promise<Map<string, SupportMessageFileRecord>>;
  /** Files never sent, created before `before`, oldest first (the daily prune removes them). */
  unsentThreadFilesBefore(before: Date, limit: number): Promise<SupportMessageFileRecord[]>;
  /** Deletes an unsent file's row; true when it was there and still unsent. */
  deleteUnsentThreadFile(id: string): Promise<boolean>;
}
