import type { IsoDate } from '../dates.js';
import type { Page, PageRequest, UpdateResult } from '../repositories/ports.js';

/**
 * MUT-2322 (epic MUT-2321): the stored side of Collections. A sequence holds only the owner's decisions (started,
 * paused, ended) and its anchor; which step is due is computed from the reminder log (engine.ts), never stored. The
 * policy is one optional row per profile over the jurisdiction pack's defaults (a null field reads the pack).
 */

/** The four stages in their only order. Their wording is the clients' (copy deck, MUT-2326); the server keeps the keys. */
export const COLLECTION_STAGES = ['friendly', 'firm', 'final', 'prelegal'] as const;
export type CollectionStage = (typeof COLLECTION_STAGES)[number];

export const COLLECTION_SEQUENCE_STATES = ['ACTIVE', 'PAUSED', 'ENDED'] as const;
export type CollectionSequenceState = (typeof COLLECTION_SEQUENCE_STATES)[number];

export const COLLECTION_PAUSE_REASONS = ['DISPUTED', 'PROMISED', 'PAYMENT_PLAN', 'OTHER'] as const;
export type CollectionPauseReason = (typeof COLLECTION_PAUSE_REASONS)[number];

export const COLLECTION_END_REASONS = ['PAID', 'STOPPED', 'CASE', 'CUSTOMER_ARCHIVED'] as const;
export type CollectionEndReason = (typeof COLLECTION_END_REASONS)[number];

/** One stage of a sequence: due `offsetDays` after the anchor; `deadlineDays` is the pay-by day the message names. */
export interface CollectionStageRule {
  key: CollectionStage;
  offsetDays: number;
  deadlineDays: number | null;
}

/** A profile's own choices; every null reads the jurisdiction pack (policy.ts `effectivePolicyOf`). */
export interface CollectionPolicyRecord {
  organizationId: string;
  stages: CollectionStageRule[] | null;
  /** Start a sequence by itself for every late customer (the daily sweep). Off by default (Basel's inbox -2, recommended). */
  autoStart: boolean;
  minDaysBetweenSteps: number | null;
  /** MUT-2323: the collection file's thresholds. */
  caseMinDaysOverdue: number | null;
  /** MUT-2323: per currency, minor units as a decimal string. */
  caseMinAmount: Record<string, string> | null;
  caseMinAttempts: number | null;
  version: number;
  updatedAt: Date;
  updatedByUserId: string | null;
}

export type CollectionPolicyInput = Omit<CollectionPolicyRecord, 'organizationId' | 'version' | 'updatedAt' | 'updatedByUserId'>;

export interface CollectionPolicyRepository {
  get(organizationId: string): Promise<CollectionPolicyRecord | null>;
  /** Replaces the row. A profile with no row is at version 1; the first write makes version 2. */
  put(input: { organizationId: string; expectedVersion: number; policy: CollectionPolicyInput; userId: string; at: Date }): Promise<UpdateResult<CollectionPolicyRecord>>;
  /** The profiles that start sequences by themselves (the sweep). */
  autoStartProfiles(): Promise<string[]>;
}

export interface CollectionSequenceRecord {
  id: string;
  organizationId: string;
  customerId: string;
  currency: string;
  state: CollectionSequenceState;
  /** The day the stage offsets count from: the oldest overdue due day at start, or a lapsed promise's day. */
  anchorOn: IsoDate;
  startedAt: Date;
  /** Null when the daily sweep started it (the policy's auto start). A plain id. */
  startedByUserId: string | null;
  pausedAt: Date | null;
  pauseReason: CollectionPauseReason | null;
  promisedOn: IsoDate | null;
  endedAt: Date | null;
  endReason: CollectionEndReason | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CollectionSequencePatch {
  state: CollectionSequenceState;
  anchorOn?: IsoDate;
  pausedAt?: Date | null;
  pauseReason?: CollectionPauseReason | null;
  promisedOn?: IsoDate | null;
  endedAt?: Date | null;
  endReason?: CollectionEndReason | null;
}

export type StartSequenceResult = { kind: 'created'; record: CollectionSequenceRecord } | { kind: 'exists'; record: CollectionSequenceRecord } | { kind: 'not_found' };

export interface CollectionSequenceRepository {
  /** One open (ACTIVE or PAUSED) sequence per customer and currency; `exists` returns the open one. `not_found` for a customer not the profile's or archived. */
  start(input: { organizationId: string; customerId: string; currency: string; anchorOn: IsoDate; userId: string | null; at: Date }): Promise<StartSequenceResult>;
  get(organizationId: string, id: string): Promise<CollectionSequenceRecord | null>;
  /** The customer's open sequences, one per currency at most. */
  openOf(organizationId: string, customerId: string): Promise<CollectionSequenceRecord[]>;
  /** The newest sequence (any state) of a customer in a currency. */
  latestOf(organizationId: string, customerId: string, currency: string): Promise<CollectionSequenceRecord | null>;
  /** Applied only at `expectedVersion`; the version moves by one. */
  update(organizationId: string, id: string, expectedVersion: number, patch: CollectionSequencePatch, at: Date): Promise<UpdateResult<CollectionSequenceRecord>>;
  /** A profile's sequences in these states, oldest first (createdAt, id). */
  list(organizationId: string, filter: { states: readonly CollectionSequenceState[] }, page: PageRequest): Promise<Page<CollectionSequenceRecord>>;
  /** Every profile's open sequences, oldest first: the daily sweep. */
  listOpen(page: PageRequest): Promise<Page<CollectionSequenceRecord>>;
}
