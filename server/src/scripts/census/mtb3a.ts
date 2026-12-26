import { PrismaClient } from '@prisma/client';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { assertOutsideRepo, bool, guarded, iso, normaliseEmail, num, str, type Reader } from './core.js';

/**
 * BAR-43: the MTB3A side of the census of real accounts. READ-ONLY (SELECT only, inside a READ ONLY transaction).
 *
 *   npm --prefix server run census:mtb3a -- --out <folder outside every repo>   (reads DATABASE_URL)
 *
 * Writes <out>/mtb3a.json. The file holds emails: it stays on the machine that ran it. The join (census:join) turns
 * it, with the Malafat file, into a report of counts and flags only.
 */
export const QUERIES = {
  people: `SELECT u."id", u."email", u."status"::text AS "status", (u."emailVerifiedAt" IS NOT NULL) AS "emailVerified",
    (u."passwordHash" IS NOT NULL) AS "hasPassword", u."passwordChosen", u."signedUpVia", (u."operatorAt" IS NOT NULL) AS "isOperator",
    u."lastSignInAt", (SELECT count(*) FROM "passkeys" p WHERE p."userId" = u."id") AS "passkeys",
    (SELECT t."method"::text FROM "two_factor" t WHERE t."userId" = u."id") AS "twoFactor"
    FROM "users" u ORDER BY u."email"`,
  orgs: `SELECT o."id", o."profileType"::text AS "profileType", o."ownerUserId", o."firmOwnerUserId", o."personalOwnerUserId",
    (o."memberSyncAt" IS NOT NULL) AS "memberSynced", (o."firmEnabledAt" IS NOT NULL) AS "firmEnabled" FROM "organizations" o`,
  memberships: `SELECT m."userId", m."organizationId", m."role"::text AS "role" FROM "memberships" m`,
  invitations: `SELECT i."organizationId", i."email", i."role"::text AS "role", i."expiresAt" FROM "firm_invitations" i WHERE i."status" = 'PENDING'`,
  seats: `SELECT e."tenantId", e."organizationId", e."email", e."malafatRole", e."userId", e."linkedAt", e."removedAt"
    FROM "external_identities" e WHERE e."provider" = 'MALAFAT'`,
} as const;

export interface Mtb3aPerson {
  userId: string; email: string; status: string; emailVerified: boolean; hasPassword: boolean; passwordChosen: boolean;
  signedUpVia: string | null; isOperator: boolean; lastSignInAt: string | null; passkeys: number; twoFactor: string | null;
}
/** `firmOwnerUserId` (MUT-2651): the named owner of a firm nobody created; absent in a census file made before it. */
export interface Mtb3aOrg { organizationId: string; profileType: string | null; ownerUserId: string | null; firmOwnerUserId?: string | null; personalOwnerUserId: string | null; memberSynced: boolean; firmEnabled: boolean }
export interface Mtb3aMembership { userId: string; organizationId: string; role: string }
export interface Mtb3aInvitation { organizationId: string; email: string; role: string; expiresAt: string | null }
export interface Mtb3aSeat { tenantId: string; organizationId: string | null; email: string; malafatRole: string; userId: string | null; linkedAt: string | null; removedAt: string | null }
export interface Mtb3aCensus {
  source: 'mtb3a'; generatedAt: string;
  people: Mtb3aPerson[]; orgs: Mtb3aOrg[]; memberships: Mtb3aMembership[]; invitations: Mtb3aInvitation[]; seats: Mtb3aSeat[];
}

export async function collectMtb3a(inner: Reader, now: Date): Promise<Mtb3aCensus> {
  const db = guarded(inner);
  const [people, orgs, memberships, invitations, seats] = await Promise.all([
    db.rows(QUERIES.people), db.rows(QUERIES.orgs), db.rows(QUERIES.memberships), db.rows(QUERIES.invitations), db.rows(QUERIES.seats),
  ]);
  return {
    source: 'mtb3a',
    generatedAt: now.toISOString(),
    people: people.map((r) => ({
      userId: str(r.id), email: normaliseEmail(str(r.email)), status: str(r.status), emailVerified: bool(r.emailVerified),
      hasPassword: bool(r.hasPassword), passwordChosen: bool(r.passwordChosen), signedUpVia: r.signedUpVia == null ? null : str(r.signedUpVia),
      isOperator: bool(r.isOperator), lastSignInAt: iso(r.lastSignInAt), passkeys: num(r.passkeys), twoFactor: r.twoFactor == null ? null : str(r.twoFactor),
    })),
    orgs: orgs.map((r) => ({
      organizationId: str(r.id), profileType: r.profileType == null ? null : str(r.profileType), ownerUserId: r.ownerUserId == null ? null : str(r.ownerUserId),
      firmOwnerUserId: r.firmOwnerUserId == null ? null : str(r.firmOwnerUserId), personalOwnerUserId: r.personalOwnerUserId == null ? null : str(r.personalOwnerUserId), memberSynced: bool(r.memberSynced), firmEnabled: bool(r.firmEnabled),
    })),
    memberships: memberships.map((r) => ({ userId: str(r.userId), organizationId: str(r.organizationId), role: str(r.role) })),
    invitations: invitations.map((r) => ({ organizationId: str(r.organizationId), email: normaliseEmail(str(r.email)), role: str(r.role), expiresAt: iso(r.expiresAt) })),
    seats: seats.map((r) => ({
      tenantId: str(r.tenantId), organizationId: r.organizationId == null ? null : str(r.organizationId), email: normaliseEmail(str(r.email)),
      malafatRole: str(r.malafatRole), userId: r.userId == null ? null : str(r.userId), linkedAt: iso(r.linkedAt), removedAt: iso(r.removedAt),
    })),
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { out: { type: 'string' } } });
  const out = resolve(values.out ?? join(homedir(), 'Work', '_census', 'bar-43'));
  assertOutsideRepo(out);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('census: DATABASE_URL must be set (reads it, writes nothing)');
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    const census = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return collectMtb3a({ rows: (sql) => tx.$queryRawUnsafe<Array<Record<string, unknown>>>(sql) }, new Date());
    });
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'mtb3a.json'), JSON.stringify(census, null, 2), { mode: 0o600 });
    console.log(`[census] mtb3a.json written to ${out}: ${census.people.length} people, ${census.orgs.length} profiles, ${census.memberships.length} memberships, ${census.seats.length} Malafat seats`);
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
