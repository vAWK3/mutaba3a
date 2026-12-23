/**
 * MUT-2257 (epic MUT-2250, ADR-661): the accountant review desk's records and its repository port (memory and Postgres).
 *
 * An item is a `support_threads` row of kind `review` (its notes are that thread's messages) plus a `review_items` row.
 * Its versions are frozen once sent; its decisions and events are append-only. A decision binds to one version: approving
 * version 2 never approves version 3. The rules live in reviews/rules.ts and reviews/status.ts (pure); the repository
 * applies a plan atomically under the item's lock (`transact`).
 */

export const REVIEW_LOCALES = ['he', 'ar', 'en'] as const;
export type ReviewLocale = (typeof REVIEW_LOCALES)[number];
/** Text in one or more of the desk's languages; at least one is present (the rules check it). */
export type LocalizedText = Partial<Record<ReviewLocale, string>>;

export const REVIEW_ITEM_KINDS = ['question', 'content'] as const;
export type ReviewItemKind = (typeof REVIEW_ITEM_KINDS)[number];
export const REVIEW_CONTENT_KINDS = ['help_page', 'post', 'calculator'] as const;
export type ReviewContentKind = (typeof REVIEW_CONTENT_KINDS)[number];

export const REVIEW_STATUSES = ['open', 'to_confirm', 'answered', 'approved', 'changes_asked', 'closed'] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const REVIEW_OUTCOMES = ['answered', 'approved', 'changes_asked', 'confirmed', 'corrected'] as const;
export type ReviewOutcome = (typeof REVIEW_OUTCOMES)[number];
export type ReviewSource = 'reviewer' | 'meeting';
export type ReviewActorKind = 'user' | 'operator' | 'admin_token' | 'system';
export type ReviewCreatedVia = 'operator' | 'agent';

export const REVIEW_EVENT_ACTIONS = [
  'created',
  'sent',
  'opened',
  'decided',
  'decision_withdrawn',
  'version_added',
  'note_added',
  'closed',
  'exported',
  'reviewer_granted',
  'reviewer_removed',
  'profile_set',
  'notice_sent',
] as const;
export type ReviewEventAction = (typeof REVIEW_EVENT_ACTIONS)[number];

export interface ReviewOption {
  key: string;
  label: LocalizedText;
}

/** A file on a version: only its facts. The bytes, when stored, sit under `storageKey`. Its name is checked by the personal-data guard. */
export interface ReviewVersionFile {
  name: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  storageKey: string | null;
}

export interface ReviewItemRecord {
  /** The `support_threads` row's id. */
  id: string;
  kind: ReviewItemKind;
  contentKind: ReviewContentKind | null;
  title: LocalizedText;
  contextUrl: string | null;
  /** Internal (a Jira key): never sent to the reviewer. */
  ticketKey: string | null;
  options: ReviewOption[];
  status: ReviewStatus;
  reviewerUserId: string | null;
  createdVia: ReviewCreatedVia;
  createdAt: Date;
  updatedAt: Date;
  closedAt: Date | null;
}

export interface ReviewVersionRecord {
  id: string;
  itemId: string;
  n: number;
  body: LocalizedText;
  whatChanged: LocalizedText | null;
  files: ReviewVersionFile[];
  contentHash: string;
  sentAt: Date | null;
  createdAt: Date;
}

/** The reviewer's public name and title as they were when he decided; null without his consent. */
export interface ReviewerPublic {
  names: LocalizedText;
  titles: LocalizedText;
}

export interface ReviewDecisionRecord {
  id: string;
  itemId: string;
  versionId: string;
  outcome: ReviewOutcome;
  source: ReviewSource;
  optionKey: string | null;
  text: string | null;
  reviewerUserId: string | null;
  reviewerPublic: ReviewerPublic | null;
  recordedByUserId: string | null;
  /** Meeting answers only: the day it was said (YYYY-MM-DD). */
  saidOn: string | null;
  createdAt: Date;
  /** Derived from a `decision_withdrawn` event; the row itself never changes. */
  withdrawnAt: Date | null;
}

export interface ReviewEventRecord {
  id: string;
  itemId: string | null;
  action: ReviewEventAction;
  actorKind: ReviewActorKind;
  actorId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
}

export interface ReviewNoteRecord {
  id: string;
  itemId: string;
  /** 'reviewer' writes as the accountant; 'operator' as staff. */
  authorKind: 'reviewer' | 'operator';
  authorUserId: string | null;
  authorName: string | null;
  body: string;
  createdAt: Date;
}

export interface ReviewerProfileRecord {
  userId: string;
  names: LocalizedText;
  titles: LocalizedText;
  nameShownConsentedAt: Date | null;
  updatedAt: Date;
}

/** An item with everything the rules read: versions oldest first, decisions oldest first (withdrawals folded in), notes oldest first. */
export interface ReviewItemState {
  item: ReviewItemRecord;
  versions: ReviewVersionRecord[];
  decisions: ReviewDecisionRecord[];
  notes: ReviewNoteRecord[];
}

export type NewReviewEvent = Omit<ReviewEventRecord, 'itemId'> & { itemId?: string | null };
export type NewReviewDecision = Omit<ReviewDecisionRecord, 'withdrawnAt'>;
export type NewReviewVersion = ReviewVersionRecord;
export type NewReviewNote = ReviewNoteRecord;

/** What a rule decided to write under the item's lock. Everything in one transaction, or nothing. */
export interface ReviewPlan {
  version?: NewReviewVersion;
  /** Marks a draft version sent (the trigger lets an unsent version change once). */
  sendVersionId?: { id: string; at: Date };
  decision?: NewReviewDecision;
  note?: NewReviewNote;
  status: ReviewStatus;
  closedAt?: Date | null;
  updatedAt: Date;
  events: NewReviewEvent[];
}

/** A rule's refusal: the route maps the code to its answer. */
export interface ReviewRefusal {
  refused: string;
  details?: Record<string, unknown>;
}

export type ReviewTransactResult<T> = { kind: 'done'; state: ReviewItemState; value: T } | { kind: 'refused'; refusal: ReviewRefusal } | { kind: 'missing' };

export interface ReviewListFilter {
  reviewerUserId?: string;
  statuses?: readonly ReviewStatus[];
  ticketKey?: string;
  limit: number;
  /** Keyset: updatedAt desc, id desc. */
  after?: { updatedAt: Date; id: string } | null;
}

export interface ApprovedReviewRow {
  item: ReviewItemRecord;
  version: ReviewVersionRecord;
  decision: ReviewDecisionRecord;
}

export interface ReviewRepository {
  /** One transaction: the `review` thread, the item, its first version (sent or a draft) and the events. */
  createItem(input: { item: ReviewItemRecord; version: NewReviewVersion; events: NewReviewEvent[]; locale: ReviewLocale }): Promise<ReviewItemState>;
  /** The item with its versions, decisions and notes; null when none (or the thread is not a review). */
  getItem(id: string): Promise<ReviewItemState | null>;
  /** Items newest change first; keyset. */
  listItems(filter: ReviewListFilter): Promise<ReviewItemRecord[]>;
  /** Counts per status of one reviewer's items. */
  countByStatus(reviewerUserId: string): Promise<Partial<Record<ReviewStatus, number>>>;
  /**
   * Under the item's lock: reads the state, asks `rule` for a plan (or a refusal), writes the plan. `missing` when the
   * item does not exist. The rule is pure and may run again on a retry.
   */
  transact<T>(itemId: string, rule: (state: ReviewItemState) => { plan: ReviewPlan; value: T } | ReviewRefusal): Promise<ReviewTransactResult<T>>;
  /** Appends events that belong to no item lock (roster changes, an export). */
  appendEvents(events: NewReviewEvent[]): Promise<void>;
  /** Events of one item, oldest first. */
  eventsOf(itemId: string): Promise<ReviewEventRecord[]>;
  /** Approved, not withdrawn, decisions made at or after `since`, oldest first, at most `limit`. */
  approvedSince(input: { since: Date; limit: number }): Promise<ApprovedReviewRow[]>;

  /** When the person was made a reviewer; null when not one. */
  reviewerAt(userId: string): Promise<Date | null>;
  /** The reviewers (users.reviewerAt set), oldest first. */
  listReviewers(): Promise<Array<{ userId: string; reviewerAt: Date }>>;
  /** Sets or clears the role, with its event, in one transaction. False when the user does not exist. */
  setReviewer(input: { userId: string; at: Date | null; event: NewReviewEvent }): Promise<boolean>;
  getProfile(userId: string): Promise<ReviewerProfileRecord | null>;
  putProfile(input: { profile: ReviewerProfileRecord; event: NewReviewEvent }): Promise<ReviewerProfileRecord>;
  /** Moves this person's read of the item forward (never back). */
  markSeen(input: { itemId: string; userId: string; at: Date }): Promise<void>;
  /** MUT-2259: when this person last opened each of these items (items never opened are absent). */
  seenAt(userId: string, itemIds: readonly string[]): Promise<Map<string, Date>>;
  /** MUT-2259: the latest `notice_sent` event for this reviewer (`metadata.reviewerUserId`), or null. */
  lastNotice(reviewerUserId: string): Promise<ReviewEventRecord | null>;
}
