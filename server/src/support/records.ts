import type { JsonObject, UserLocale } from '../repositories/ports.js';
import type { SupportPriorityLevel } from './clock.js';
import type { SupportCategory } from './priority.js';
import type { SupportSettingsRecord } from './settings.js';

/** MUT-1240 (epic MUT-1238, ADR-470): the support desk's records and its repository port (memory and Postgres). */
export type SupportStatus = 'open' | 'waiting_on_person' | 'closed';
export type SupportOutcome = 'product_fix' | 'guide' | 'answer';
export type SupportChannel = 'web' | 'ios' | 'android' | 'email';
export type SupportAuthorKind = 'person' | 'staff' | 'system';
export type SupportMessageKind = 'message' | 'reply' | 'note';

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
  createdAt: Date;
}

export type NewSupportThread = Omit<SupportThreadRecord, 'id' | 'updatedAt' | 'firstReplyAt' | 'personSeenAt' | 'nudgedAt' | 'lateNudgedAt' | 'closedAt' | 'outcome' | 'ownerId' | 'status' | 'replyTokenHash' | 'unverifiedSender'> & { unverifiedSender?: boolean };
export type NewSupportMessage = Omit<SupportMessageRecord, 'id' | 'threadId' | 'externalId'> & { externalId?: string | null };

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
}
