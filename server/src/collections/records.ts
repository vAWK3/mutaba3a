import type { IsoDate } from '../dates.js';
import type { AttachmentRecord, Page, PageRequest, UpdateResult } from '../repositories/ports.js';

/**
 * MUT-2322 (epic MUT-2321): the stored side of Collections. A sequence holds only the owner's decisions (started,
 * paused, ended) and its anchor; which step is due is computed from the reminder log (engine.ts), never stored. The
 * policy is one optional row per profile over the jurisdiction pack's defaults (a null field reads the pack).
 */

/** The four stages in their only order. Their wording is the clients' (copy deck, MUT-2326); the server keeps the keys. */
export const COLLECTION_STAGES = ['friendly', 'firm', 'final', 'prelegal'] as const;
export type CollectionStage = (typeof COLLECTION_STAGES)[number];

/** MUT-2338: how far a customer is chased: the two reminders only, or through the final and pre-legal notices. */
export const COLLECTION_LEVELS = ['REMINDERS', 'ESCALATE'] as const;
export type CollectionLevel = (typeof COLLECTION_LEVELS)[number];

const REMINDER_STAGES: readonly CollectionStage[] = ['friendly', 'firm'];

/** The stages a level runs, from the policy's (MUT-2338). */
export function stagesForLevel<T extends { key: CollectionStage }>(level: CollectionLevel, stages: readonly T[]): T[] {
  return stages.filter((s) => level === 'ESCALATE' || REMINDER_STAGES.includes(s.key));
}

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
  /** MUT-2338: the level of a customer with none of their own; null reads the pack. No API sets it yet. */
  defaultLevel: CollectionLevel | null;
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

// ---- MUT-2323: the collection file (code: "case"): decisions and evidence ----------------------------------------

/** The kinds of evidence a person attaches to a collection file (the jurisdiction pack lists which it offers). */
export const CASE_EVIDENCE_KINDS = ['AGREEMENT', 'SERVICE_PROOF', 'CORRESPONDENCE', 'POSTAL_RECEIPT', 'OTHER'] as const;
export type CaseEvidenceKind = (typeof CASE_EVIDENCE_KINDS)[number];

/** A collection file's decisions only; whether it is ready is computed (case.ts), never stored. */
export interface CollectionCaseRecord {
  id: string;
  organizationId: string;
  customerId: string;
  currency: string;
  dismissedAt: Date | null;
  /** The file's item stays off Home and the ready list until this day (exclusive of it: back on it). */
  dismissedUntil: string | null;
  dismissedByUserId: string | null;
  /** The owner took it further (a lawyer, the court): the sequence ended CASE. */
  actedAt: Date | null;
  actedByUserId: string | null;
  lastExportedAt: Date | null;
  /** The daily run noted it ready once (`collection_case_ready`). */
  readyNotedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CollectionCasePatch = Partial<Pick<CollectionCaseRecord, 'dismissedAt' | 'dismissedUntil' | 'dismissedByUserId' | 'actedAt' | 'actedByUserId' | 'lastExportedAt' | 'readyNotedAt'>>;

export interface CollectionCaseRepository {
  get(organizationId: string, customerId: string, currency: string): Promise<CollectionCaseRecord | null>;
  /** The profile's files (decisions), any customer. */
  listOf(organizationId: string): Promise<CollectionCaseRecord[]>;
  /** Creates the row on first use; `undefined` fields are left as they are. */
  set(input: { organizationId: string; customerId: string; currency: string; patch: CollectionCasePatch; at: Date }): Promise<CollectionCaseRecord>;
}

export interface CaseEvidenceRecord {
  id: string;
  organizationId: string;
  customerId: string;
  /** Null: for the customer in every currency (an agreement usually is). */
  currency: string | null;
  kind: CaseEvidenceKind;
  /** Its file: an attachment row of kind CASE_EVIDENCE (one evidence row per file). */
  attachmentId: string;
  createdAt: Date;
  createdByUserId: string | null;
  deletedAt: Date | null;
}

export interface CaseEvidenceRepository {
  /** A CASE_EVIDENCE attachment in PENDING_UPLOAD and its evidence row, together. Never listed by /v1/attachments. */
  start(input: { id: string; attachmentId: string; organizationId: string; customerId: string; currency: string | null; kind: CaseEvidenceKind; filename: string; mimeType: string; sizeBytes: number; storageKey: string; userId: string; requestId: string | null; at: Date }): Promise<{ evidence: CaseEvidenceRecord; file: AttachmentRecord }>;
  /** A live evidence row of the profile, with its file. */
  get(organizationId: string, id: string): Promise<{ evidence: CaseEvidenceRecord; file: AttachmentRecord } | null>;
  /** PENDING_UPLOAD → READY, pinned to the verified generation (the scan reads it). Idempotent. */
  completeFile(organizationId: string, id: string, at: Date, generation: string | null): Promise<AttachmentRecord | null>;
  /** A customer's live evidence (with files), for one currency and for every currency (`currency` null rows), oldest first. */
  listOf(organizationId: string, customerId: string, currency: string): Promise<Array<{ evidence: CaseEvidenceRecord; file: AttachmentRecord }>>;
  /** Removes it (and soft-deletes its file); kept until `purgeOld`. Null when there is none. */
  remove(input: { organizationId: string; id: string; at: Date }): Promise<CaseEvidenceRecord | null>;
  /** Deletes rows removed before `before` and their files; answers the files' storage keys (the caller deletes the objects). */
  purgeOld(before: Date): Promise<string[]>;
}
