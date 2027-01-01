import type { Mtb3aCensus } from '../scripts/census/mtb3a.js';
import type { TeamClient } from './team-client.js';
import type { BusinessTeamRepository } from '../repositories/ports.js';
import { planBackfill } from '../scripts/team-backfill/plan.js';
import { reconcileAll, type BrandSnapshot, type DetailsSource, type ReconcileKnowledge } from '../scripts/team-backfill/reconcile.js';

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
  /** What MTB3A recorded of each business's team (`business_teams`). */
  teams: ReconcileKnowledge['teams'];
  /** Every MTB3A user id. */
  userIds: ReadonlySet<string>;
  /** MUT-2722: the names of the businesses, only with TEAM_NAMES. Never a personal profile's. */
  names?: ReadonlyMap<string, string>;
  /** MUT-2862: names by language and the current logo, by business; only with TEAM_BRAND. */
  brands?: ReadonlyMap<string, BrandSnapshot>;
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
  /** Changes with no timestamp in MTB3A (a change of owner or role, a removal): counted in `drift`, not dated. */
  undatedChanges: number;
  /** Team rows of people who are not MTB3A users, left alone (another app's staff). */
  kept: number;
  /** Team rows left alone because MTB3A can't tell whose they are; `team:backfill --reconcile` lists them. */
  unsure: number;
  /** Businesses whose owner was changed in the team (dry run: would be). */
  ownerMoved: number;
  /** Of `skipped`: not copied because the team has another owner id and it could not be changed. */
  ownerChanged: number;
  /** Of `ownerChanged`: the same owner, who linked their Barmajiyat account after the last copy. */
  ownerLinked: number;
  /** Businesses whose name was sent to the team (dry run: would be). Not part of `drift`. */
  renamed: number;
  /** Businesses whose name could not be sent. */
  nameStuck: number;
  /** Businesses whose names by language or logo were sent (dry run: would be). Not part of `drift`. */
  detailsSent: number;
  /** Businesses whose names or logo could not be sent. */
  detailsStuck: number;
}

export const knowledgeOf = (s: Pick<TeamSnapshot, 'teams' | 'userIds' | 'uids'>): ReconcileKnowledge => ({ teams: s.teams, userIds: s.userIds, linkedUids: new Set(s.uids.values()) });
const rowsIn = (list: ReadonlyArray<{ ids: readonly string[] }>): number => list.reduce((n, b) => n + b.ids.length, 0);

/** Beyond this the copy is behind the budget and a Sentry message is sent (BAR-46 AC2). */
export const TEAM_MIRROR_LAG_ALERT_SECONDS = 120;

/** A stuck business stays stuck, so its Sentry message repeats daily, not every run. */
export const TEAM_OWNER_ALERT_EVERY_MS = 86_400_000;

export interface TeamReconciler {
  run(dryRun: boolean): Promise<TeamReconcileSummary>;
}

export function createTeamReconciler(deps: {
  load: () => Promise<TeamSnapshot>;
  client: Pick<TeamClient, 'state' | 'seed' | 'mirrorMember' | 'changeOwner' | 'rename' | 'setNames' | 'setLogo' | 'removeLogo'>;
  teams: Pick<BusinessTeamRepository, 'record'>;
  now: () => Date;
  /** MUT-2862: reads one stored logo's file, only when it has to be sent. */
  logo?: DetailsSource['logo'];
  log?: DetailsSource['log'];
}): TeamReconciler {
  /** Refused logo files, for the life of this process. */
  const refused = new Set<string>();
  return {
    async run(dryRun) {
      const snapshot = await deps.load();
      const plan = planBackfill(snapshot.census, snapshot.uids, deps.now(), snapshot.names);
      // The plan's member ids are the uid once claimed, else the MTB3A user id: date each by the same key.
      const startedAt = new Map<string, Date>();
      for (const m of snapshot.census.memberships) {
        const at = snapshot.memberSince.get(`${m.organizationId}:${m.userId}`);
        if (at) startedAt.set(`${m.organizationId}:${snapshot.uids.get(m.userId) ?? m.userId}`, at);
      }
      const now = deps.now().getTime();
      const seen: { oldest: number | null; undated: number } = { oldest: null, undated: 0 };
      const details = snapshot.brands && deps.logo ? { brands: snapshot.brands, logo: deps.logo, refused, log: deps.log ?? (() => undefined) } : undefined;
      const report = await reconcileAll(deps.client, plan.plans, { dryRun, known: knowledgeOf(snapshot), records: { teams: deps.teams, now: deps.now }, ...(details ? { details } : {}), onOps: (orgId, ops, actual) => {
        const known = new Set(actual?.members.map((m) => m.id));
        for (const op of ops) {
          // Only a person MTB3A has and the copy lacks can be dated (their membership began at a known time). A first
          // seed, a change of owner or role and a removal have no timestamp in MTB3A: they are counted, not dated.
          const at = op.op === 'mirror' && op.status === 'ACTIVE' && !known.has(op.id) ? startedAt.get(`${orgId}:${op.id}`) : undefined;
          if (!at) { seen.undated += 1; continue; }
          const age = Math.max(0, Math.round((now - at.getTime()) / 1000));
          seen.oldest = seen.oldest === null ? age : Math.max(seen.oldest, age);
        }
      } });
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
        kept: rowsIn(report.kept),
        unsure: rowsIn(report.unsure),
        ownerMoved: report.ownerMoved.length,
        ownerChanged: report.ownerStuck.length,
        ownerLinked: report.ownerStuck.filter((b) => b.linked).length,
        renamed: report.renamed.length,
        nameStuck: report.nameStuck.length,
        detailsSent: report.detailed.length,
        detailsStuck: report.detailStuck.length,
      };
    },
  };
}
