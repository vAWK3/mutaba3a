import { PrismaClient } from '@prisma/client';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { TeamClient } from '../../identity/team-client.js';
import { knowledgeOf } from '../../identity/team-reconciler.js';
import { readTeamSnapshot } from '../../identity/team-snapshot-db.js';
import { prismaBusinessTeams } from '../../repositories/prisma-business-teams.js';
import { planBackfill } from './plan.js';
import { reconcileAll } from './reconcile.js';

/**
 * BAR-46: seeds the Team service from MTB3A. DRY RUN unless `--apply`. Reads inside a READ ONLY transaction (the census
 * reader) and writes to the Team service, one idempotent seed per business, in sorted order, and to MTB3A's own
 * `business_teams` record of what it put there (reconcile.ts says why).
 *
 *   npm --prefix server run team:backfill                       prints the plan's counts (no personal data)
 *   TEAM_SERVICE_URL=... TEAM_SERVICE_SECRET=... npm --prefix server run team:backfill -- --apply
 *   ... run team:backfill -- --reconcile            diff against the Team service (dry run: counts, and the opaque ids of rows left alone)
 *   ... run team:backfill -- --reconcile --apply    bring the copy to MTB3A (the MIRROR; also the drift check before a flip)
 *
 * TEAM_NAMES=true sends the businesses' names too (MUT-2722), and TEAM_BRAND=true, with --reconcile, their names per language and logos (MUT-2862), as the job does with those settings. No name is ever printed.
 *
 * Starts every seeded business in MIRROR (ADR-711 d3): MTB3A stays authoritative and the access path is unchanged.
 */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { apply: { type: 'boolean', default: false }, only: { type: 'string' }, reconcile: { type: 'boolean', default: false } } });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('team:backfill: DATABASE_URL must be set (read only)');
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const snapshot = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return readTeamSnapshot({ rows: (sql) => tx.$queryRawUnsafe<Array<Record<string, unknown>>>(sql) }, { names: process.env.TEAM_NAMES === 'true', brand: process.env.TEAM_BRAND === 'true' });
    });
    const plan = planBackfill(snapshot.census, snapshot.uids, new Date(), snapshot.names);
    const reconcile = (client: TeamClient, dryRun: boolean) =>
      reconcileAll(client, selected, {
        dryRun, known: knowledgeOf(snapshot), records: { teams: prismaBusinessTeams(() => db), now: () => new Date() },
        ...(snapshot.brands ? { details: { brands: snapshot.brands, refused: new Set<string>(), log: (line) => console.error(JSON.stringify(line)),
          logo: async (orgId, logoId) => db.issuerLogo.findFirst({ where: { id: logoId, organizationId: orgId }, select: { bytes: true, contentType: true } }) } } : {}),
      });
    const selected = values.only ? plan.plans.filter((p) => p.orgId === values.only) : plan.plans;
    console.log(JSON.stringify({ mode: values.apply ? 'apply' : 'dry-run', ...plan.counts, skippedBusinesses: plan.skipped }, null, 2));
    if (values.reconcile && !values.apply) {
      const b = process.env.TEAM_SERVICE_URL, k = process.env.TEAM_SERVICE_SECRET;
      if (b && k) console.log(JSON.stringify(await reconcile(new TeamClient({ baseUrl: b, app: 'mtb3a', secret: k }), true)));
      return;
    }
    if (!values.apply) return;
    const base = process.env.TEAM_SERVICE_URL;
    const secret = process.env.TEAM_SERVICE_SECRET;
    if (!base || !secret) throw new Error('team:backfill: --apply needs TEAM_SERVICE_URL and TEAM_SERVICE_SECRET');
    const client = new TeamClient({ baseUrl: base, app: 'mtb3a', secret });
    if (values.reconcile) {
      console.log(JSON.stringify(await reconcile(client, false)));
      return;
    }
    let created = 0, changed = 0;
    const teams = prismaBusinessTeams(() => db);
    for (const p of selected) {
      // What MTB3A puts in the team is recorded first (its own rows are what a later reconcile may mark REMOVED).
      const before = snapshot.teams.get(p.orgId);
      if (before?.source !== 'TEAM') await teams.record({ organizationId: p.orgId, source: 'MIRROR', mirroredMemberIds: [...new Set([...(before?.mirroredMemberIds ?? []), ...p.members.map((m) => m.id)])].sort(), at: new Date() });
      const r = await client.seed(p.orgId, p.ownerId, p.members, ...(p.name ? [p.name] : []));
      if (r.created) created += 1;
      else if (r.changed) changed += 1;
    }
    console.log(JSON.stringify({ seeded: selected.length, created, changed, unchanged: selected.length - created - changed }));
  } finally {
    await db.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
