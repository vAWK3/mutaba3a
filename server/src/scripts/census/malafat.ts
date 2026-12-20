import { PrismaClient } from '@prisma/client';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { assertOutsideRepo, bool, guarded, normaliseEmail, num, str, type Reader } from './core.js';
import type { MalafatCensus, MalafatUser } from './join.js';

/**
 * BAR-43: the Malafat side of the census of real accounts. READ-ONLY (SELECT only, inside a READ ONLY transaction).
 *
 * Malafat keeps one Postgres schema per firm (`tenant_<slug>`, database `control_plane` on Cloud SQL
 * `malafat-production:me-west1:malafat-prod-db-small`); each firm has a Secret Manager entry
 * `tenants_<slug>_database_url`. The reader lists those entries, takes the connection from the first, starts the Cloud SQL
 * proxy for the one command and reads every firm's `User` and `webauthn_credentials` rows.
 *
 *   npm --prefix server run census:malafat -- --out <folder outside every repo>
 *
 * Writes <out>/malafat.json (emails: it stays on this machine). Prints counts only.
 */
export const PROJECT = 'malafat-production';
export const INSTANCE = 'malafat-production:me-west1:malafat-prod-db-small';
const SECRET_NAME = /^tenants_([a-z0-9_]+)_database_url$/;

export interface MalafatTenant { tenantId: string; schema: string }

/** A schema name goes into SQL as an identifier: only the shape Malafat generates is accepted. */
export function assertSchemaName(schema: string): string {
  if (!/^tenant_[a-z0-9_]+$/.test(schema)) throw new Error(`census: unexpected schema name "${schema}"`);
  return schema;
}

export function usersQuery(schema: string): string {
  const s = `"${assertSchemaName(schema)}"`;
  return `SELECT u."id", u."email", u."role"::text AS "role", u."isActive", u."isReadOnly",
    (u."firebaseUid" IS NOT NULL AND u."firebaseUid" <> '') AS "hasFirebaseUid",
    u."mfa_enabled" AS "mfaEnabled", u."totp_enabled" AS "totp", u."email_otp_enabled" AS "emailOtp",
    (u."linked_external_identity_id" IS NOT NULL) AS "hybrid",
    (SELECT count(*) FROM ${s}."webauthn_credentials" w WHERE w."user_id" = u."id" AND w."revoked_at" IS NULL) AS "passkeys"
    FROM ${s}."User" u ORDER BY u."email"`;
}

export async function collectMalafat(inner: Reader, tenants: MalafatTenant[], now: Date): Promise<MalafatCensus> {
  const db = guarded(inner);
  const users: MalafatUser[] = [];
  for (const t of [...tenants].sort((a, b) => a.tenantId.localeCompare(b.tenantId))) {
    for (const r of await db.rows(usersQuery(t.schema))) {
      users.push({
        tenantId: t.tenantId, userId: str(r.id), email: normaliseEmail(str(r.email)), role: str(r.role), isActive: bool(r.isActive),
        isReadOnly: bool(r.isReadOnly), hasFirebaseUid: bool(r.hasFirebaseUid), mfaEnabled: bool(r.mfaEnabled), totp: bool(r.totp),
        emailOtp: bool(r.emailOtp), hybrid: bool(r.hybrid), passkeys: num(r.passkeys),
      });
    }
  }
  return { source: 'malafat', generatedAt: now.toISOString(), tenants: tenants.map((t) => t.tenantId).sort(), users };
}

const gcloud = (args: string[]): string => execFileSync('gcloud', [...args, `--project=${PROJECT}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** Tenant secrets, read through gcloud into memory only; the URLs hold a password and are never printed or written. */
function readTenantUrls(): Array<{ slug: string; url: URL }> {
  const names = gcloud(['secrets', 'list', '--format=value(name)']).split('\n').map((n) => n.split('/').pop() ?? '').filter((n) => SECRET_NAME.test(n));
  return names.map((n) => ({ slug: SECRET_NAME.exec(n)![1]!, url: new URL(gcloud(['secrets', 'versions', 'access', 'latest', `--secret=${n}`]).replace(/\?.*$/, (q) => q.replace(/ /g, '%20'))) }));
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { out: { type: 'string' }, port: { type: 'string' } } });
  const out = resolve(values.out ?? join(homedir(), 'Work', '_census', 'bar-43'));
  assertOutsideRepo(out);
  const port = values.port ?? '5441';
  const found = readTenantUrls();
  if (found.length === 0) throw new Error('census: no tenants_*_database_url secrets found');
  const tenants: MalafatTenant[] = found.map((f) => ({ tenantId: f.slug, schema: assertSchemaName(f.url.searchParams.get('schema') ?? `tenant_${f.slug}`) }));
  const first = found[0]!.url;
  const url = `postgresql://${first.username}:${first.password}@127.0.0.1:${port}/${first.pathname.replace(/^\//, '')}`;

  const proxy: ChildProcess = spawn('cloud-sql-proxy', ['--address', '127.0.0.1', '--port', port, INSTANCE], { stdio: 'ignore' });
  const db = new PrismaClient({ datasources: { db: { url } } });
  try {
    await new Promise((r) => setTimeout(r, 4000));
    const census = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return collectMalafat({ rows: (sql) => tx.$queryRawUnsafe<Array<Record<string, unknown>>>(sql) }, tenants, new Date());
    });
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'malafat.json'), JSON.stringify(census, null, 2), { mode: 0o600 });
    console.log(`[census] malafat.json written to ${out}: ${census.tenants.length} firms, ${census.users.length} users`);
  } finally {
    await db.$disconnect();
    proxy.kill();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
