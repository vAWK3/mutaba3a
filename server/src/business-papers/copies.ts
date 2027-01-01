import type { AuditEventInput } from '../repositories/ports.js';
import type { PaperState } from '../makhzan/paper-copies.js';
import { isReviewers } from '../reviewers.js';

/**
 * MUT-2496 (ADR-822): what is owed to Makhzan of the business papers. MTB3A keeps the original. The papers' own changes
 * write the row in their transaction; the job (copy-job.ts) works it. Nothing here holds a name, a file name or a kind.
 */
export interface CopyTask {
  paperId: string;
  organizationId: string;
  revision: number;
  /** Which taking of the row this is: a later one makes this one's answer count for nothing. */
  tries: number;
  /** The paper is gone here: erase it there. */
  erase: boolean;
}

/** A paper as it is at `revision`, read in one statement. */
export interface PaperToCopy {
  organizationId: string;
  paperId: string;
  revision: number;
  kind: string;
  name: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  state: PaperState;
  /** Of the bytes Makhzan took; null: it has to be sent them. */
  sha256: string | null;
  errorCode: string | null;
  file: { storageKey: string; generation: string | null; scanStatus: string } | null;
}

export type CopyResult =
  /** Makhzan keeps `revision` with this sha256, checked clean. */
  | { arrived: string }
  | { retryAt: Date; code: string; sha256?: string }
  /** Not tried again until the paper changes. */
  | { stopped: string }
  /** Makhzan is at a revision of its own: this one is above it, and due at once. */
  | { revise: number }
  | 'erased';

/** A business's papers and what is known of their copies (the script). `revision` null: never queued. */
export interface PaperCopyStatus {
  paperId: string;
  kind: string;
  issuedOn: string | null;
  expiresOn: string | null;
  state: PaperState;
  revision: number | null;
  arrivedRevision: number | null;
  sha256: string | null;
  errorCode: string | null;
}

/** For the operator: counts and codes. `wanted` = arrived + waiting + failed; `erasing` apart. */
export interface PaperCopyCounts {
  organizationId: string;
  on: boolean;
  wanted: number;
  arrived: number;
  waiting: number;
  failed: number;
  erasing: number;
  codes: Record<string, number>;
}

/** Owed by a business that was deleted here: all it had there (`makhzanRequestId` null), or one request it asked. */
export interface MakhzanErasure {
  id: string;
  organizationId: string;
  makhzanRequestId: string | null;
  tries: number;
}

/** How long the job holds a paper: longer than sending one takes, its time limits included. */
export const COPY_LEASE_MS = 5 * 60_000;
/** What a deleted business owes waits this long, so a copy that was on its way when it was deleted is erased too. */
export const erasureDue = (purgedAt: Date): Date => new Date(purgedAt.getTime() + COPY_LEASE_MS);

export interface PaperCopyRepository {
  /** Since when the business's papers are copied; null = off. */
  switchOf(organizationId: string): Promise<Date | null>;
  /** Queues nothing that is there already. False: no such business. */
  setSwitch(input: { organizationId: string; enabled: boolean; at: Date; audit: AuditEventInput[] }): Promise<boolean>;
  /** The next due row, held for `leaseMs`. A paper of a business that is off waits; an erasure never does. */
  claimCopy(at: Date, leaseMs: number): Promise<CopyTask | null>;
  toCopy(paperId: string): Promise<PaperToCopy | null>;
  /** `arrived` counts for the revision that was sent, whatever changed since; anything else only for the last taking. */
  settleCopy(input: CopyTask & { at: Date; result: CopyResult }): Promise<void>;
  overview(): Promise<PaperCopyCounts[]>;
  /** Every paper of the business that is still here, replaced and removed ones too. */
  papersOf(organizationId: string): Promise<PaperCopyStatus[]>;
  /** MUT-2497: owes the papers that never were. How many. */
  queue(organizationId: string, at: Date): Promise<number>;
  /** MUT-2497: owes these again, bytes and all. How many were this business's. */
  again(organizationId: string, paperIds: readonly string[], at: Date): Promise<number>;
  claimErasure(at: Date, leaseMs: number): Promise<MakhzanErasure | null>;
  settleErasure(input: { id: string; tries: number; result: 'done' | { retryAt: Date; code: string } }): Promise<void>;
  erasuresWaiting(): Promise<{ waiting: number; codes: Record<string, number> }>;
}

/** Nothing is wrong with the paper: it goes by itself once the reason is gone. Every other code is a failure to look at. */
export const WAITING_CODES: ReadonlySet<string> = new Set(['NOT_SCANNED', 'CHECKING', 'UNAVAILABLE', 'RATE_LIMITED', 'NOT_ENABLED', 'BUSINESS_STOPPED']);

interface CopyRow {
  organizationId: string;
  erase: boolean;
  revision: number;
  arrivedRevision: number | null;
  errorCode: string | null;
}
export function copyCounts(rows: readonly CopyRow[], on: ReadonlySet<string>): PaperCopyCounts[] {
  const all = new Map<string, PaperCopyCounts>();
  const of = (organizationId: string) => {
    const known = all.get(organizationId) ?? { organizationId, on: on.has(organizationId), wanted: 0, arrived: 0, waiting: 0, failed: 0, erasing: 0, codes: {} };
    all.set(organizationId, known);
    return known;
  };
  for (const id of on) of(id);
  for (const row of rows) {
    const counts = of(row.organizationId);
    if (row.erase) counts.erasing += 1;
    else {
      counts.wanted += 1;
      counts[row.arrivedRevision === row.revision ? 'arrived' : row.errorCode === null || WAITING_CODES.has(row.errorCode) ? 'waiting' : 'failed'] += 1;
    }
    if (row.errorCode !== null) counts.codes[row.errorCode] = (counts.codes[row.errorCode] ?? 0) + 1;
  }
  // MUT-2860: the store reviewers' business is in no operator list.
  return [...all.values()].filter((c) => !isReviewers(c.organizationId)).sort((a, b) => a.organizationId.localeCompare(b.organizationId));
}

export const stateOf = (paper: { replacedAt: Date | null; deletedAt: Date | null }): PaperState => (paper.replacedAt ? 'replaced' : paper.deletedAt ? 'removed' : 'current');
