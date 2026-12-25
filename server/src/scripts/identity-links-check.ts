import { pathToFileURL } from 'node:url';
import { iso, str, type Reader } from './census/core.js';

/**
 * MUT-1753 (AC9, ADR-782): before this release a Barmajiyat account could be connected with the password alone while
 * the second step was still unpassed. This lists connections made by password on accounts with two-step sign-in on where
 * nobody has signed in through Barmajiyat since. Read-only (one SELECT in a READ ONLY transaction); ids and counts only.
 *
 *   DATABASE_URL=… npm --prefix server run identity:links-check
 *
 * Then `npm run identity:unlink -- --user <id>` for one the person does not recognise. A connection whose two-step was
 * turned on later is listed too: the table keeps no history to tell them apart.
 */
export interface UnconfirmedLink { userId: string; linkedAt: string }

/** A sign-in is `user.signed_in` with `method: identity`, on any of the person's profiles; the connecting attempt itself counts once its second step passed. */
export const UNCONFIRMED_LINKS_SQL = `
SELECT b."userId", b."linkedAt"
FROM "barmajiyat_identities" b
JOIN "two_factor" t ON t."userId" = b."userId"
WHERE b."proof" = 'PASSWORD'
  AND NOT EXISTS (
    SELECT 1 FROM "audit_events" a
    WHERE a."entityType" = 'user' AND a."entityId" = b."userId"::text AND a."action" = 'user.signed_in'
      AND a."metadata"->>'method' = 'identity' AND a."createdAt" >= b."linkedAt"
  )
ORDER BY b."linkedAt", b."userId"`;
export const LINK_COUNTS_SQL = `SELECT count(*)::int AS "total", (count(*) FILTER (WHERE "proof" = 'PASSWORD'))::int AS "byPassword" FROM "barmajiyat_identities"`;

export async function readUnconfirmedLinks(reader: Reader): Promise<{ total: number; byPassword: number; links: UnconfirmedLink[] }> {
  const [counts] = await reader.rows(LINK_COUNTS_SQL);
  const links = (await reader.rows(UNCONFIRMED_LINKS_SQL)).map((r) => ({ userId: str(r.userId), linkedAt: iso(r.linkedAt) ?? '' }));
  return { total: Number(counts?.total ?? 0), byPassword: Number(counts?.byPassword ?? 0), links };
}

export function reportLines(found: Awaited<ReturnType<typeof readUnconfirmedLinks>>): string[] {
  return [
    `connections: ${found.total}, by password: ${found.byPassword}`,
    `by password, two-step sign-in on, no sign-in through Barmajiyat since: ${found.links.length}`,
    ...found.links.map((l) => `${l.userId}  connected ${l.linkedAt}`),
  ];
}

async function main(): Promise<number> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required');
    return 2;
  }
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const found = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return readUnconfirmedLinks({ rows: (sql) => tx.$queryRawUnsafe<Array<Record<string, unknown>>>(sql) });
    });
    for (const line of reportLines(found)) console.log(line);
    return 0;
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(
    (code) => process.exit(code),
    (err: unknown) => {
      console.error(err);
      process.exit(1);
    },
  );
}
