import type { Mtb3aCensus } from '../scripts/census/mtb3a.js';
import type { TeamClient } from './team-client.js';
import { planBackfill } from '../scripts/team-backfill/plan.js';
import { reconcileAll } from '../scripts/team-backfill/reconcile.js';

/**
 * BAR-78 (BAR-46, ADR-711 d3): the MIRROR reconciler as a scheduled job. One run reads MTB3A's businesses (the census,
 * read only), diffs each against the Team service's copy and, unless `dryRun`, brings the copy to MTB3A. Idempotent: a
 * second run finds nothing to do. A business already flipped to TEAM is skipped by the diff (the Team service is its
 * truth), and PERSONAL profiles never reach the plan (ADR-722). No person data leaves in the summary: counts and ages.
 */
export interface TeamSnapshot {
  census: Pick<Mtb3aCensus, 'orgs' | 'memberships' | 'invitations'>;
  /** MTB3A user id to Identity uid, for the people who claimed one. */
  uids: ReadonlyMap<string, string>;
  /** When each membership began, keyed `${organizationId}:${userId}`. */
  memberSince: ReadonlyMap<string, Date>;
}

export interface TeamReconcileSummary {
  dryRun: boolean;
  businesses: number;
  /** Businesses whose copy already equalled MTB3A. */
  inSync: number;
  /** Operations needed (dry run) or sent (apply). */
  drift: number;
  changed: number;
  seeded: number;
  skipped: number;
  /** Age of the oldest dated change the copy was missing; null when nothing dated was missing. */
  oldestUnmirroredSeconds: number | null;
  /** Changes with no timestamp in MTB3A (a role change, a removal): counted in `drift`, not dated. */
  undatedChanges: number;
}

/** Beyond this the copy is behind the budget and a Sentry message is sent (BAR-46 AC2). */
export const TEAM_MIRROR_LAG_ALERT_SECONDS = 120;

export interface TeamReconciler {
  run(dryRun: boolean): Promise<TeamReconcileSummary>;
}

export function createTeamReconciler(deps: {
  load: () => Promise<TeamSnapshot>;
  client: Pick<TeamClient, 'state' | 'seed' | 'mirrorMember'>;
  now: () => Date;
}): TeamReconciler {
  return {
    async run(dryRun) {
      const snapshot = await deps.load();
      const plan = planBackfill(snapshot.census, snapshot.uids, deps.now());
      // The plan's member ids are the uid once claimed, else the MTB3A user id: date each by the same key.
      const startedAt = new Map<string, Date>();
      for (const m of snapshot.census.memberships) {
        const at = snapshot.memberSince.get(`${m.organizationId}:${m.userId}`);
        if (at) startedAt.set(`${m.organizationId}:${snapshot.uids.get(m.userId) ?? m.userId}`, at);
      }
      const now = deps.now().getTime();
      const seen: { oldest: number | null; undated: number } = { oldest: null, undated: 0 };
      const report = await reconcileAll(deps.client, plan.plans, dryRun, (orgId, ops, actual) => {
        const known = new Set(actual?.members.map((m) => m.id));
        for (const op of ops) {
          // Only a person MTB3A has and the copy lacks can be dated (their membership began at a known time). A first
          // seed, a role change and a removal have no timestamp in MTB3A: they are counted, not dated.
          const at = op.op === 'mirror' && op.status === 'ACTIVE' && !known.has(op.id) ? startedAt.get(`${orgId}:${op.id}`) : undefined;
          if (!at) { seen.undated += 1; continue; }
          const age = Math.max(0, Math.round((now - at.getTime()) / 1000));
          seen.oldest = seen.oldest === null ? age : Math.max(seen.oldest, age);
        }
      });
      return {
        dryRun,
        businesses: report.businesses,
        inSync: report.inSync,
        drift: report.operations,
        changed: report.changed,
        seeded: report.seeded,
        skipped: report.skipped.length,
        oldestUnmirroredSeconds: seen.oldest,
        undatedChanges: seen.undated,
      };
    },
  };
}
