import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

/**
 * MUT-1456 (ADR-475): every live expense group becomes a project with no customer, and its members join it. The rules
 * and the writes are prisma/sql/mut1456_groups_to_projects.sql; this runs that file in one transaction and prints counts.
 *
 *   DATABASE_URL=… npm run projects:migrate-groups -- --dry   # the same run, rolled back: what it would do
 *   DATABASE_URL=… npm run projects:migrate-groups            # apply
 *
 * Run it right after PROJECTS_V2 is switched on (the group routes then answer 410, so groups stand still). Idempotent:
 * a group already moved is skipped, so a second run changes nothing. It deletes nothing: the group tables stay until
 * MUT-1460, and mut1456_group_project_map says which project each group became.
 */

const GROUPS_TO_PROJECTS_SQL = new URL('../../prisma/sql/mut1456_groups_to_projects.sql', import.meta.url);
/** A profile holds at most 200 groups; this bounds the whole run, not one profile. */
const TRANSACTION_TIMEOUT_MS = 5 * 60_000;

export interface GroupsToProjectsCounts {
  /** Groups that became projects. */
  groups: number;
  /** Of those, how many took a " (2)" because the name was taken. */
  renamed: number;
  /** Expenses that joined a project. */
  joined: number;
}

class DryRun extends Error {
  constructor(readonly counts: GroupsToProjectsCounts) {
    super('dry run');
  }
}

export async function migrateGroupsToProjects(db: PrismaClient, options: { dry?: boolean } = {}): Promise<GroupsToProjectsCounts> {
  const sql = readFileSync(GROUPS_TO_PROJECTS_SQL, 'utf8');
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(sql);
        const [row] = await tx.$queryRaw<Array<{ counts: string }>>`SELECT current_setting('mut1456.counts') AS counts`;
        const counts = JSON.parse(row!.counts) as GroupsToProjectsCounts;
        if (options.dry) throw new DryRun(counts);
        return counts;
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  } catch (err) {
    if (err instanceof DryRun) return err.counts;
    throw err;
  }
}

const isMain = process.argv[1]?.endsWith('groups-to-projects.ts') || process.argv[1]?.endsWith('groups-to-projects.js');
if (isMain) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('groups-to-projects: DATABASE_URL is not set');
    process.exit(1);
  }
  const dry = process.argv.includes('--dry');
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const c = await migrateGroupsToProjects(db, { dry });
    console.log(`groups-to-projects${dry ? ' (dry)' : ''}: ${c.groups} groups became projects (${c.renamed} renamed), ${c.joined} expenses joined a project`);
  } finally {
    await db.$disconnect();
  }
}
