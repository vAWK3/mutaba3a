import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { officeClientGrant } from '../accountants/office.js';
import { assertClientReadable } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { defaultPack } from '../jurisdictions/index.js';
import type { AccountantGrantRecord, LedgerStore } from '../repositories/ports.js';
import { categoryOf, effectiveRanges, nextFree, rangesProblem, type NumberingCategory, type NumberingRanges } from './numbering.js';
import { deskKey, type ClientRecord, type ClientRecordWrite, type DeskKey } from './records.js';

/**
 * MUT-1407 (epic MUT-1400, ADR-474): an accountant's numbers and notes. No number is assigned by itself: the card asks
 * for a proposal when the client's type is settled and the accountant saves it (Basel, 2026-12-08: no approve step).
 */
const notFound = () => new ApiError('NOT_FOUND', 'Not found');

/** The accountant's ACTIVE grant on the profile, readable under the Accountant plan; anything else is one 404 (or 402 past the free client books). MUT-1410 reads the grant (its accept time starts the "Changed by the client" marks). */
export async function clientDoor(store: LedgerStore, baseStore: LedgerStore, plan: AccountantPlanConfig, userId: string, profileId: string, now: Date, officeOn = false): Promise<AccountantGrantRecord> {
  // MUT-1548: through the office the person works in while ACCOUNTANT_OFFICE is on (as selectProfile).
  const grant = officeOn ? await officeClientGrant(store, userId, profileId) : await store.accountantGrants.findActive(userId, profileId);
  if (!grant) throw notFound();
  await assertClientReadable(baseStore, plan, grant, userId, now);
  return grant;
}

/**
 * MUT-1547 (ADR-512): the desk a client's records belong to: the grant's office while ACCOUNTANT_OFFICE is on (and the
 * grant names one), else the person's own. The person stays the writer of new rows.
 */
export function deskOfGrant(userId: string, grant: Pick<AccountantGrantRecord, 'officeOrganizationId'>, officeOn: boolean): DeskKey {
  return deskKey(userId, grant.officeOrganizationId, officeOn);
}

/** MUT-1547: the person's desk outside any one client (ranges, the desk list): their office, else their own. */
export async function deskOfPerson(store: LedgerStore, userId: string, officeOn: boolean): Promise<DeskKey> {
  const owned = await store.accountantGrants.officeOf(userId);
  // MUT-1548: on, a partner who owns no office works in the one they are a member of.
  const officeId = owned ?? (officeOn ? ((await store.accountantGrants.officeMembershipOf(userId))?.officeId ?? null) : null);
  return deskKey(userId, officeId, officeOn);
}

/** The ranges in force for the desk: its own per category, else the jurisdiction's default. */
export async function rangesOf(store: LedgerStore, key: DeskKey): Promise<NumberingRanges> {
  return effectiveRanges(await store.clientRecords.rangesOf(key), defaultPack().clientNumbering.defaults);
}

/** Saves a partial set of ranges over the ones in force; 422 when a bound is invalid or two categories overlap. */
export async function saveRanges(store: LedgerStore, key: DeskKey, patch: Partial<NumberingRanges>, at: Date): Promise<NumberingRanges> {
  const next = { ...(await rangesOf(store, key)), ...patch } as NumberingRanges;
  const problem = rangesProblem(next);
  if (problem) {
    const reason = problem.reason === 'OVERLAP' ? 'RANGE_OVERLAP' : 'RANGE_INVALID';
    throw new ApiError('VALIDATION_FAILED', problem.reason === 'OVERLAP' ? 'Two categories share a number' : 'A range needs a start from 1 and an end that is not before it', {
      reason,
      category: problem.category,
      ...(problem.reason === 'OVERLAP' ? { other: problem.other } : {}),
    });
  }
  await store.clientRecords.setRanges(key, next, at);
  return next;
}

/** The next free number for a client: its category from the tax identity (OTHER while it has no business type). */
export async function proposeNumber(store: LedgerStore, key: DeskKey, profileId: string): Promise<{ category: NumberingCategory; proposed: number | null }> {
  const [identity, ranges, records] = await Promise.all([store.taxIdentities.get(profileId), rangesOf(store, key), store.clientRecords.listFor(key)]);
  const category = categoryOf(identity?.businessType ?? null);
  const used = records.filter((r) => r.organizationId !== profileId && r.clientNumber !== null).map((r) => r.clientNumber as number);
  return { category, proposed: nextFree(ranges[category], used) };
}

const versionMismatch = (currentVersion: number) => new ApiError('CONFLICT', 'The entity changed since you read it; re-read and retry with the current version', { reason: 'VERSION_MISMATCH', currentVersion });

/** What an unsaved record reads as. */
export const NO_RECORD = { clientNumber: null, notes: null, version: 0 } as const;

export async function saveRecord(store: LedgerStore, key: DeskKey, profileId: string, write: ClientRecordWrite, expectedVersion: number | null, at: Date): Promise<ClientRecord> {
  const result = await store.clientRecords.put(key, profileId, write, expectedVersion, at);
  switch (result.kind) {
    case 'created':
    case 'updated':
      return result.record;
    case 'stale':
      throw versionMismatch(result.record.version);
    case 'not_found':
      throw versionMismatch(0);
    case 'taken':
      throw new ApiError('CONFLICT', 'You already use this number for another client', { reason: 'CLIENT_NUMBER_TAKEN', heldBy: result.heldBy });
  }
}

/** The names of the fields a write sets (never their values): what the audit row carries. */
export function fieldsOf(write: ClientRecordWrite): string[] {
  return (['clientNumber', 'notes'] as const).filter((f) => write[f] !== undefined);
}
