import { PrismaClient } from '@prisma/client';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { TeamClient } from '../../identity/team-client.js';
import { collectMtb3a } from '../census/mtb3a.js';
import { guarded } from '../census/core.js';
import { planBackfill } from './plan.js';
import { reconcileAll } from './reconcile.js';

/**
 * BAR-46: seeds the Team service from MTB3A. DRY RUN unless `--apply`. Reads inside a READ ONLY transaction (the census
 * reader) and writes only to the Team service, one idempotent seed per business, in sorted order.
 *
 *   npm --prefix server run team:backfill                       prints the plan's counts (no personal data)
 *   TEAM_SERVICE_URL=... TEAM_SERVICE_SECRET=... npm --prefix server run team:backfill -- --apply
 *   ... run team:backfill -- --reconcile            diff against the Team service (dry run: counts only)
 *   ... run team:backfill -- --reconcile --apply    bring the copy to MTB3A (the MIRROR; also the drift check before a flip)
 *
 * Starts every seeded business in MIRROR (ADR-711 d3): MTB3A stays authoritative and the access path is unchanged.
 */
async function main(): Promise<void> {
  const { values } = parseArgs({ options: { apply: { type: 'boolean', default: false }, only: { type: 'string' }, reconcile: { type: 'boolean', default: false } } });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('team:backfill: DATABASE_URL must be set (read only)');
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const { census, uids } = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const reader = { rows: (sql: string) => tx.$queryRawUnsafe<Array<Record<string, unknown>>>(sql) };
      const links = await guarded(reader).rows('SELECT "userId", "uid" FROM "barmajiyat_identities"');
      return { census: await collectMtb3a(reader, new Date()), uids: new Map(links.map((r) => [String(r.userId), String(r.uid)])) };
    });
    const plan = planBackfill(census, uids, new Date());
    const selected = values.only ? plan.plans.filter((p) => p.orgId === values.only) : plan.plans;
    console.log(JSON.stringify({ mode: values.apply ? 'apply' : 'dry-run', ...plan.counts, skippedBusinesses: plan.skipped }, null, 2));
    if (values.reconcile && !values.apply) {
      const b = process.env.TEAM_SERVICE_URL, k = process.env.TEAM_SERVICE_SECRET;
      if (b && k) console.log(JSON.stringify(await reconcileAll(new TeamClient({ baseUrl: b, app: 'mtb3a', secret: k }), selected, true)));
      return;
    }
    if (!values.apply) return;
    const base = process.env.TEAM_SERVICE_URL;
    const secret = process.env.TEAM_SERVICE_SECRET;
    if (!base || !secret) throw new Error('team:backfill: --apply needs TEAM_SERVICE_URL and TEAM_SERVICE_SECRET');
    const client = new TeamClient({ baseUrl: base, app: 'mtb3a', secret });
    if (values.reconcile) {
      console.log(JSON.stringify(await reconcileAll(client, selected, false)));
      return;
    }
    let created = 0, changed = 0;
    for (const p of selected) {
      const r = await client.seed(p.orgId, p.ownerId, p.members);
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
