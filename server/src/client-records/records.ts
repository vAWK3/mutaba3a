import type { NumberingCategory, NumberingRanges, NumberRange } from './numbering.js';

/** MUT-1407 (epic MUT-1400, ADR-474): what one accountant keeps about one client book: its number, private notes, and when they last opened its identity. */
export interface ClientRecord {
  accountantUserId: string;
  organizationId: string;
  clientNumber: number | null;
  /** The accountant's own notes; never logged, never in an audit row, never shown to the profile's owners. */
  notes: string | null;
  /** MUT-1410 writes it: when the accountant last opened this client's identity (the client's later changes are marked for them). */
  identitySeenAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** One write: absent keeps the field, null clears it. */
export interface ClientRecordWrite {
  clientNumber?: number | null;
  notes?: string | null;
}

export type ClientRecordPutResult =
  | { kind: 'created' | 'updated'; record: ClientRecord }
  | { kind: 'stale'; record: ClientRecord }
  | { kind: 'not_found' }
  /** The number is held by another of the accountant's clients (`heldBy`: that profile's id). */
  | { kind: 'taken'; heldBy: string };

/**
 * MUT-1407 (ADR-474). Session only. The routes check that the person may read the profile (an ACTIVE grant) before any
 * call; the store holds the uniqueness of a number per accountant (a partial unique index, one definition in memory).
 */
export interface ClientRecordRepository {
  get(accountantUserId: string, organizationId: string): Promise<ClientRecord | null>;
  /** Every record of the accountant (one read for the whole desk list and for the numbers in use). */
  listFor(accountantUserId: string): Promise<ClientRecord[]>;
  /** `expectedVersion` null creates the row (stale when one exists); otherwise the write applies only at that version. */
  put(accountantUserId: string, organizationId: string, write: ClientRecordWrite, expectedVersion: number | null, at: Date): Promise<ClientRecordPutResult>;
  /** The accountant opened the client's identity: stamps `identitySeenAt` (the row is created when absent). The version stays. */
  markIdentitySeen(accountantUserId: string, organizationId: string, at: Date): Promise<ClientRecord>;
  /** The accountant's own ranges, by category; a category with none uses the pack default. */
  rangesOf(accountantUserId: string): Promise<Map<NumberingCategory, NumberRange>>;
  /** Replaces the accountant's ranges with this full set (the caller has validated it). */
  setRanges(accountantUserId: string, ranges: NumberingRanges, at: Date): Promise<void>;
}
