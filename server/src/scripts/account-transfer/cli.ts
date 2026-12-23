import { PrismaClient } from '@prisma/client';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { assertOutsideRepo, type Reader } from '../census/core.js';
import { createIdentityApi, emptyManifest, type IdentityApi, type IdentityUser, type TransferManifest } from './identity-api.js';
import { planTransfer, readTransferInputs, type TransferPlan } from './plan.js';
import { buildVerifyReport, readVerifyInputs, runImport, runLink, runRollback, type LinkWriter } from './steps.js';

/**
 * Account transfer CLI (docs/operations/account-transfer-mtb3a.md). Every subcommand is a DRY RUN unless `--apply`.
 * Prints counts only. Files (plan, manifest, verify detail) hold addresses or ids: mode 0600, in a folder outside
 * every repository. Reads run inside a READ ONLY transaction; only `link --apply` and `rollback --links --apply`
 * write, and only `barmajiyat_identities` rows and their audit lines.
 *
 *   npm --prefix server run transfer -- <export-plan|import|link|verify|rollback> --out <folder> [--apply] [--only <userId>]
 *   env: DATABASE_URL, IDENTITY_PROJECT, IDENTITY_ACCESS_TOKEN (gcloud auth print-access-token)
 */
const say = (o: unknown): void => console.log(JSON.stringify(o, null, 2));
const need = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`transfer: ${name} must be set`);
  return v;
};
const identityApi = (): IdentityApi => createIdentityApi({ project: need('IDENTITY_PROJECT'), accessToken: need('IDENTITY_ACCESS_TOKEN') });
const write = (dir: string, name: string, data: unknown): void => {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), JSON.stringify(data, null, 2), { mode: 0o600 });
};
const read = <T>(dir: string, name: string): T => {
  const p = join(dir, name);
  if (!existsSync(p)) throw new Error(`transfer: ${name} not found in ${dir}; run the earlier step first`);
  return JSON.parse(readFileSync(p, 'utf8')) as T;
};

async function readOnly<T>(db: PrismaClient, fn: (r: Reader) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    return fn({ rows: (sql) => tx.$queryRawUnsafe<Array<Record<string, unknown>>>(sql) });
  });
}

/** The only writes: one `barmajiyat_identities` row (proof OPERATOR) or its removal, each with one audit line, in one transaction. */
export function prismaLinkWriter(db: PrismaClient): LinkWriter {
  const audit = (tx: Pick<PrismaClient, 'auditEvent'>, orgId: string | null, userId: string, action: string, at: Date) =>
    orgId ? tx.auditEvent.create({ data: { organizationId: orgId, actorType: 'SYSTEM', actorId: null, action, entityType: 'user', entityId: userId, metadata: { proof: 'OPERATOR', via: 'account-transfer' }, createdAt: at } }) : Promise.resolve(null);
  return {
    write: ({ userId, uid, auditOrgId, at }) =>
      db.$transaction(async (tx) => {
        const byUid = await tx.barmajiyatIdentity.findUnique({ where: { uid } });
        const byUser = await tx.barmajiyatIdentity.findUnique({ where: { userId } });
        if (byUid && byUid.userId === userId) return 'exists' as const;
        if (byUid || byUser) return 'conflict' as const;
        await tx.barmajiyatIdentity.create({ data: { uid, userId, proof: 'OPERATOR', linkedAt: at } });
        await audit(tx, auditOrgId, userId, 'user.identity_linked', at);
        return 'linked' as const;
      }),
    remove: ({ userId, uid, auditOrgId, at }) =>
      db.$transaction(async (tx) => {
        const row = await tx.barmajiyatIdentity.findUnique({ where: { userId } });
        if (!row || row.uid !== uid || row.proof !== 'OPERATOR') return false;
        await tx.barmajiyatIdentity.delete({ where: { userId } });
        await audit(tx, auditOrgId, userId, 'user.identity_unlinked', at);
        return true;
      }),
  };
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' }, apply: { type: 'boolean', default: false }, only: { type: 'string' }, 'no-identity': { type: 'boolean', default: false },
      'gate-days': { type: 'string' }, 'allow-user': { type: 'string', multiple: true }, links: { type: 'boolean', default: false },
      identity: { type: 'boolean', default: false }, 'include-signed-in': { type: 'boolean', default: false },
    },
  });
  const cmd = positionals[0];
  const out = resolve(values.out ?? join(homedir(), 'Work', '_census', 'transfer-mtb3a'));
  assertOutsideRepo(out);
  const now = new Date();
  const opts = { apply: values.apply, only: values.only, now };
  const db = new PrismaClient({ datasources: { db: { url: need('DATABASE_URL') } } });
  try {
    if (cmd === 'export-plan') {
      const inputs = await readOnly(db, (r) => readTransferInputs(r, now));
      let byEmail = new Map<string, IdentityUser>();
      let byUid = new Map<string, IdentityUser>();
      if (!values['no-identity']) {
        const api = identityApi();
        const active = inputs.people.filter((p) => p.status === 'ACTIVE');
        byEmail = await api.byEmails(active.map((p) => p.email));
        byUid = await api.byUids(active.map((p) => p.userId));
      }
      const plan = planTransfer({ people: inputs.people, census: inputs.census, links: inputs.links, identityByEmail: byEmail, identityByUid: byUid, now });
      write(out, 'plan.json', plan);
      say({ step: 'export-plan', identityChecked: !values['no-identity'], ...plan.counts, writtenTo: out });
    } else if (cmd === 'import') {
      const plan = read<TransferPlan>(out, 'plan.json');
      const manifest = existsSync(join(out, 'manifest.json')) ? read<TransferManifest>(out, 'manifest.json') : emptyManifest(need('IDENTITY_PROJECT'), now);
      const res = await runImport(plan, identityApi(), manifest, opts);
      if (values.apply) write(out, 'manifest.json', manifest);
      say({ step: 'import', ...res });
    } else if (cmd === 'link') {
      const plan = read<TransferPlan>(out, 'plan.json');
      const manifest = existsSync(join(out, 'manifest.json')) ? read<TransferManifest>(out, 'manifest.json') : emptyManifest(need('IDENTITY_PROJECT'), now);
      const res = await runLink(plan, identityApi(), prismaLinkWriter(db), manifest, opts);
      if (values.apply) write(out, 'manifest.json', manifest);
      say({ step: 'link', ...res });
    } else if (cmd === 'verify') {
      const days = Number(values['gate-days'] ?? '5');
      const inputs = await readOnly(db, async (r) => ({ ...(await readTransferInputs(r, now)), ...(await readVerifyInputs(r, days)) }));
      const ownerIds = new Set(inputs.census.memberships.filter((m) => m.role === 'OWNER').map((m) => m.userId));
      const report = await buildVerifyReport(identityApi(), { people: inputs.people, links: inputs.links, ownerIds, legacy: inputs.legacy, identitySignedIn: inputs.identitySignedIn, allowed: new Set(values['allow-user'] ?? []), gateDays: days });
      const { who, ...counts } = report;
      write(out, 'verify.json', report);
      say({ step: 'verify', ...counts, waiting: { unlinked: who.unlinked.length, owners: who.ownersWaiting.length, legacy: who.legacyActive.length }, detailIn: out });
    } else if (cmd === 'rollback') {
      if (!values.links && !values.identity) throw new Error('transfer: rollback needs --links, --identity or both');
      const plan = read<TransferPlan>(out, 'plan.json');
      const manifest = read<TransferManifest>(out, 'manifest.json');
      const res = await runRollback(plan, identityApi(), prismaLinkWriter(db), manifest, { ...opts, links: values.links, identity: values.identity, includeSignedIn: values['include-signed-in'] });
      say({ step: 'rollback', ...res });
    } else {
      throw new Error('transfer: usage: transfer <export-plan|import|link|verify|rollback> --out <folder> [--apply]');
    }
  } finally {
    await db.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    // Only our own messages are printed: a database or HTTP error may quote a value.
    console.error(e instanceof Error && /^(transfer|identity|census|verify):/.test(e.message) ? e.message : 'transfer: failed (details withheld; rerun with the failing step alone)');
    process.exit(1);
  });
}
