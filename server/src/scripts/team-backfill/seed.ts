import { TeamClientError, type TeamClient } from '../../identity/team-client.js';
import type { BusinessTeamRecord, BusinessTeamRepository } from '../../repositories/ports.js';
import type { TeamPlan } from './plan.js';

const HOME = 'mtb3a';
/** The Team service's own refusals of a business that isn't MTB3A's to copy. Anything else stops the run, as before. */
const NOT_OURS = new Set(['NOT_MIRRORED', 'ORG_NOT_FOUND', 'EMPLOYEES_HELD_BY_TEAM']);

export interface SeedReport {
  seeded: number;
  created: number;
  changed: number;
  unchanged: number;
  /** Left as they are: the business started in another app, or its team runs itself. Opaque ids only. */
  skipped: Array<{ orgId: string; reason: 'OTHER_HOME' | 'NOT_MIRROR' | 'TEAM_MISSING' | 'REFUSED' }>;
}

/**
 * `team:backfill --apply` (BAR-46). BAR-131: a business whose home app isn't MTB3A, or whose team is its own (TEAM), is
 * never seeded, and nothing is recorded as mirrored for it. Each is asked about first, because MTB3A's own record may be
 * missing or old; one that is refused is named and the ones after it are still seeded.
 *
 * "None" is also the answer for a business MTB3A isn't connected to. So there the record waits for the seed: a refused one leaves
 * none. A run that stops between the two is mended by the next, which finds the business and records it.
 */
export async function seedAll(
  client: Pick<TeamClient, 'organization' | 'seed'>,
  plans: readonly TeamPlan[],
  options: { known: ReadonlyMap<string, Pick<BusinessTeamRecord, 'source' | 'mirroredMemberIds'>>; teams: Pick<BusinessTeamRepository, 'record'>; now: () => Date },
): Promise<SeedReport> {
  const report: SeedReport = { seeded: 0, created: 0, changed: 0, unchanged: 0, skipped: [] };
  for (const p of plans) {
    const before = options.known.get(p.orgId);
    const org = await client.organization(p.orgId);
    if (org && org.home !== HOME) { report.skipped.push({ orgId: p.orgId, reason: 'OTHER_HOME' }); continue; }
    if (org && org.source !== 'MIRROR') { report.skipped.push({ orgId: p.orgId, reason: 'NOT_MIRROR' }); continue; }
    // Its team is its own and isn't there: seeding would hand it back to MTB3A (as in reconcile.ts).
    if (!org && before?.source === 'TEAM') { report.skipped.push({ orgId: p.orgId, reason: 'TEAM_MISSING' }); continue; }
    const record = () => options.teams.record({ organizationId: p.orgId, source: 'MIRROR', mirroredMemberIds: [...new Set([...(before?.mirroredMemberIds ?? []), ...p.members.map((m) => m.id)])].sort(), at: options.now() });
    // What MTB3A puts in the team is recorded first (its own rows are what a later reconcile may mark REMOVED).
    if (org) await record();
    try {
      const r = await client.seed(p.orgId, p.ownerId, p.members, ...(p.name ? [p.name] : []));
      if (!org) await record();
      report.seeded += 1;
      if (r.created) report.created += 1;
      else if (r.changed) report.changed += 1;
      else report.unchanged += 1;
    } catch (e) {
      if (!(e instanceof TeamClientError) || !NOT_OURS.has(e.code)) throw e;
      report.skipped.push({ orgId: p.orgId, reason: 'REFUSED' });
    }
  }
  return report;
}
