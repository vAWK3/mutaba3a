import { createHash } from 'node:crypto';
import type { LedgerStore, TeamDetailsCarry } from '../repositories/ports.js';
import { TeamClientError, type TeamBusinessDetails, type TeamClient, type TeamTaken } from './team-client.js';
import type { Logger } from '../logger.js';
import { saveTeamDetails } from './team-details-save.js';

/**
 * MUT-2898 (ADR-846): a business that kept its details in the Team service (BAR-379) starts its MTB3A record with them.
 * `addFromTeam` marks the new record; the mark goes once MTB3A has told Team "taken", and nobody is asked again. Team
 * deletes what was taken, so it is said only after everything is saved here, and a stop at any point is finished by a
 * later visit: the same Team version is never saved twice, so an edit made in MTB3A in between stays.
 * Nothing here logs or audits a value: field names and error codes only.
 */
export type TeamDetailsClient = Pick<TeamClient, 'businessDetails' | 'businessDetailsImage' | 'takeBusinessDetails'>;

/** `later`: out of time, the next visit goes on. `waiting`: something in Team must change first. `busy`: another visit has it. */
export type CarryOutcome = 'done' | 'later' | 'waiting' | 'busy';
/** Throws when Team or the database gives no answer. */
export type CarryTeamDetails = (input: { organizationId: string; ownerUserId: string; requestId: string | null; over: () => boolean }) => Promise<CarryOutcome>;

/** Longer than any visit runs; a visit that died gives the work up after it. */
const CLAIM_MS = 30_000;
/** The owner may change the details while they are being taken; then they are read again. */
const ROUNDS = 3;
/** Saved, but for values MTB3A refuses: Team keeps everything until each is corrected there or filled in here. */
const REFUSED = '|refused';

/** What was saved: the version, and which of the newer groups this Team service sent with it. */
const keyOf = (d: TeamBusinessDetails): string => `${d.version}${d.brand ? '|brand' : ''}${d.images ? '|images' : ''}`;

/** A Team service that did not send a group does not know its field here (400). */
const takenOf = (d: TeamBusinessDetails): TeamTaken => ({
  version: d.version,
  ...(d.brand ? { brand: true as const } : {}),
  ...(d.images ? { images: { signature: d.images.signature?.sha256 ?? null, stamp: d.images.stamp?.sha256 ?? null } } : {}),
});

/** Why it failed, with nothing of the business in it: a database or validation message may quote a value. */
export const carryFailure = (error: unknown): string => (error instanceof TeamClientError ? error.message : error instanceof Error ? error.name : 'unknown');

export function createCarryTeamDetails(options: {
  store: LedgerStore;
  client: TeamDetailsClient;
  now: () => Date;
  /** The countries this server issues in (`invoicingJurisdictions`). */
  live: readonly string[];
  /** Whether a picture can be drawn on a PDF; null = not checked. */
  prints: ((bytes: Uint8Array) => Promise<boolean>) | null;
  /** Operators see which fields are refused; never a value. */
  logger: Pick<Logger, 'warn'>;
}): CarryTeamDetails {
  const { store, client, now, live, prints, logger } = options;
  const teams = store.businessTeams;

  async function carry({ organizationId, ownerUserId, requestId, over }: Parameters<CarryTeamDetails>[0], progress: TeamDetailsCarry): Promise<CarryOutcome> {
    const note = () => teams.noteDetails({ organizationId, ...progress, at: now() });
    for (let round = 0; round < ROUNDS; round += 1) {
      if (over()) return 'later';
      const details = await client.businessDetails(organizationId);
      if (!details) {
        await teams.endDetails(organizationId);
        return 'done';
      }
      const key = keyOf(details);
      // A refused version is tried again on every visit: the value may have been filled in here since.
      const refusedBefore = progress.savedAs === key + REFUSED;
      if (progress.savedAs !== key) {
        const saved = await saveTeamDetails(details, {
          store, organizationId, ownerUserId, requestId, now, live, prints, over, progress, note, sameVersion: refusedBefore,
          readImage: async (kind, sha256) => {
            const bytes = await client.businessDetailsImage(organizationId, kind);
            return bytes && createHash('sha256').update(bytes).digest('hex') === sha256 ? bytes : null;
          },
        });
        if (saved === 'over') return 'later';
        if (saved === 'again') continue;
        progress.savedAs = saved.refused.length > 0 ? key + REFUSED : key;
        await note();
        if (saved.refused.length > 0) {
          if (!refusedBefore) logger.warn({ organizationId, fields: saved.refused }, 'team details refused; the Team service keeps them');
          return 'waiting';
        }
      }
      // BAR-382 (platform D-53): "taken" deletes Team's copy, and the other apps ask MTB3A for the country, which it
      // can't answer from what is saved here yet (MUT-2902, MUT-2903). So a business with a country stays in Team too.
      if (details.address?.country) return 'waiting';
      if (over()) return 'later';
      if (await client.takeBusinessDetails(organizationId, takenOf(details))) {
        await teams.endDetails(organizationId);
        return 'done';
      }
      // Changed in Team since it was read: nothing was deleted there.
      progress.savedAs = null;
    }
    return 'waiting';
  }

  return async (input) => {
    const at = now();
    const progress = await teams.claimDetails({ organizationId: input.organizationId, at, until: new Date(at.getTime() + CLAIM_MS) });
    if (!progress) return 'busy';
    try {
      return await carry(input, progress);
    } finally {
      // Left claimed, it is free again after CLAIM_MS.
      await teams.releaseDetails(input.organizationId).catch(() => {});
    }
  };
}
