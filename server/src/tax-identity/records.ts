import type { IssuerIdentityCopy } from '../business-identity/compose.js';
import type { SealedIdNumber } from '../repositories/ports.js';
import type { FieldChanges } from './business-type.js';
import type { TaxIdentityPlainValues } from './plan-write.js';
import type { TaxIdentityIssuingFacts } from './required.js';

/** MUT-1406 (ADR-474): a business profile's tax identity as stored (`profile_tax_identities`). */
export interface TaxIdentityRecord extends TaxIdentityPlainValues, SealedIdNumber {
  organizationId: string;
  fieldChanges: FieldChanges;
  answeredAt: Date | null;
  answeredByUserId: string | null;
  laterAt: Date | null;
  ownerSeenAt: Date | null;
  /** MUT-1853 (ADR-541, Q4): a bookkeeper last reminded the owners to complete these details. */
  ownerRemindedAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** One write: the new plain values, the ID columns when they change, the whole `fieldChanges` map, the answered stamp. */
export interface TaxIdentityWrite extends TaxIdentityPlainValues {
  /** Present = replace the three ID columns (all null clears them); absent = keep them. */
  sealed?: SealedIdNumber;
  fieldChanges: FieldChanges;
  /** Stamped only when the row has none yet. */
  answered: { at: Date; userId: string } | null;
}

export type TaxIdentityPutResult = { kind: 'created' | 'updated'; record: TaxIdentityRecord } | { kind: 'stale'; record: TaxIdentityRecord } | { kind: 'not_found' };

/** What /v1/me's `taxIdentityState` is read from (MUT-1406 follow-up: the business type and track decide ANSWERED). */
export interface TaxIdentityState extends Pick<TaxIdentityPlainValues, 'businessType' | 'incomeTaxTrack'> {
  answeredAt: Date | null;
  laterAt: Date | null;
}

/** A business profile whose issuer number is a person's, waiting for the one-off sealing job (MUT-1406 AC 2). */
export interface TaxIdentityIdBackfill {
  organizationId: string;
  vatId: string;
}

/**
 * MUT-1406 (ADR-474). Session only, like payroll: the owner's door (`ownedProfileOf`) and the accountant's (MUT-1410)
 * check who may act before any call; the backfill job runs on the store beneath the guard.
 */
export interface TaxIdentityRepository {
  get(organizationId: string): Promise<TaxIdentityRecord | null>;
  /** MUT-1407: the identities of these profiles in one read (the accountant's client list); profiles with no row are absent. */
  listOf(organizationIds: readonly string[]): Promise<TaxIdentityRecord[]>;
  /** One read for /v1/me: the answered and Later stamps, business type and track of the profiles that have a row. */
  statesOf(organizationIds: readonly string[]): Promise<Map<string, TaxIdentityState>>;
  /**
   * `expectedVersion` null creates the row (stale when one exists); otherwise the write applies only at that version.
   * In the same transaction, when the profile has issuer details, their legal name and dealer type (`dealerTypeOf`) are
   * set to the identity's and their version goes up (ADR-474 d2). MUT-1962 (ADR-554, ONE_BUSINESS_IDENTITY): with
   * `issuerCopy`, that copy is written instead (every field it holds that differs; version + 1 once).
   */
  put(organizationId: string, write: TaxIdentityWrite, expectedVersion: number | null, at: Date, issuerCopy?: IssuerIdentityCopy): Promise<TaxIdentityPutResult>;
  /** The owner chose Later: stamps `laterAt` (the row is created when absent). The version stays. */
  markLater(organizationId: string, at: Date): Promise<TaxIdentityRecord>;
  /** The owner opened Business details: stamps `ownerSeenAt` (the row is created when absent). The version stays. */
  markOwnerSeen(organizationId: string, at: Date): Promise<TaxIdentityRecord>;
  /**
   * MUT-1853 (ADR-541): what issuing reads of a profile's identity (whether each number is there, never a number) and the
   * last owner reminder; null when the profile has no row. A read any principal that may issue on the profile makes.
   */
  issuingFactsOf(organizationId: string): Promise<(TaxIdentityIssuingFacts & { ownerRemindedAt: Date | null }) | null>;
  /**
   * MUT-1853 (Q4): stamps `ownerRemindedAt` = `at` unless a reminder was stamped after `since` (the row is created when
   * absent). `claimed` false = one was already sent in the window; `remindedAt` is the stamp that stands. Atomic.
   */
  claimOwnerReminder(organizationId: string, at: Date, since: Date): Promise<{ claimed: boolean; remindedAt: Date }>;
  /** Rows with no ID and no company number whose issuer number is a person's (not 51, 52 or 58), by profile id. */
  listIdBackfill(after: string | null, limit: number): Promise<TaxIdentityIdBackfill[]>;
  /** Seals the backfilled ID onto a row that still has none and no company number; false when it already has one. */
  setBackfilledId(organizationId: string, sealed: SealedIdNumber, at: Date): Promise<boolean>;
}
