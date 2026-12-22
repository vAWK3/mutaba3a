import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { PrismaClient } from '@prisma/client';
import { effectTable, formatEffectTable, type EffectDelivery, type EffectPerson } from './mail-effect-core.js';

/**
 * MUT-2049: read-only operator script. What did the MUT-1852 mail (`earlier-setup`, `earlier-welcome`) do? Rebuilds who was
 * mailed from `email_deliveries.keyDigest` (sha256 of `earlier:<audience>:<userId>`) and prints counts per audience against an
 * unmailed baseline. Counts only: no address, name or id reaches stdout or a log. The send log is pruned at 30 days on every API
 * start, so run it before 2027-01-11:
 *
 *   DATABASE_URL=… npm --prefix server run mail:effect -- --read-only-ack
 *
 * It refuses without `--read-only-ack` and without DATABASE_URL, and every read runs in `SET TRANSACTION READ ONLY`.
 */
const REPORT_TIMEOUT_MS = 120_000;
const EARLIER_TEMPLATES = ['earlier-setup', 'earlier-welcome'];

type Tx = Pick<PrismaClient, 'user' | 'session' | 'emailDelivery' | 'emailSuppression' | 'accountSetupToken' | 'receivable' | 'expense' | 'issuedDocument'>;

const minDate = (a: Date | null | undefined, b: Date | null | undefined): Date | null => (a && b ? (a < b ? a : b) : (a ?? b ?? null));
const maxDate = (a: Date | null | undefined, b: Date | null | undefined): Date | null => (a && b ? (a > b ? a : b) : (a ?? b ?? null));

export async function readEffectInput(tx: Tx): Promise<{ people: EffectPerson[]; deliveries: EffectDelivery[] }> {
  const [users, sessions, tokens, suppressions, deliveries, receivables, expenses, documents] = await Promise.all([
    tx.user.findMany({ select: { id: true, email: true, createdAt: true, lastSignInAt: true } }),
    tx.session.groupBy({ by: ['userId'], _max: { createdAt: true } }),
    tx.accountSetupToken.groupBy({ by: ['userId'], where: { usedAt: { not: null }, userId: { not: null } }, _max: { usedAt: true } }),
    tx.emailSuppression.findMany({ select: { email: true, createdAt: true } }),
    tx.emailDelivery.findMany({ where: { template: { in: EARLIER_TEMPLATES } }, select: { keyDigest: true, status: true, createdAt: true } }),
    tx.receivable.groupBy({ by: ['createdByUserId'], where: { createdByUserId: { not: null } }, _min: { createdAt: true }, _max: { createdAt: true } }),
    tx.expense.groupBy({ by: ['createdByUserId'], where: { createdByUserId: { not: null } }, _min: { createdAt: true }, _max: { createdAt: true } }),
    tx.issuedDocument.groupBy({ by: ['createdByUserId'], _min: { issuedAt: true }, _max: { issuedAt: true } }),
  ]);
  const sessionAt = new Map(sessions.map((s) => [s.userId, s._max.createdAt]));
  const setupAt = new Map(tokens.map((t) => [t.userId, t._max.usedAt]));
  const suppressedAt = new Map(suppressions.map((s) => [s.email, s.createdAt]));
  const first = new Map<string, Date | null>();
  const last = new Map<string, Date | null>();
  const note = (id: string | null, lo: Date | null | undefined, hi: Date | null | undefined) => {
    if (!id) return;
    first.set(id, minDate(first.get(id), lo));
    last.set(id, maxDate(last.get(id), hi));
  };
  for (const r of receivables) note(r.createdByUserId, r._min.createdAt, r._max.createdAt);
  for (const r of expenses) note(r.createdByUserId, r._min.createdAt, r._max.createdAt);
  for (const r of documents) note(r.createdByUserId, r._min.issuedAt, r._max.issuedAt);
  return {
    people: users.map((u) => ({
      id: u.id,
      email: u.email,
      createdAt: u.createdAt,
      lastSignInAt: u.lastSignInAt,
      lastSessionAt: sessionAt.get(u.id) ?? null,
      setupUsedAt: setupAt.get(u.id) ?? null,
      firstEntryAt: first.get(u.id) ?? null,
      lastEntryAt: last.get(u.id) ?? null,
      suppressedAt: suppressedAt.get(u.email) ?? null,
    })),
    deliveries,
  };
}

export async function runMailEffect(argv: string[], env: NodeJS.ProcessEnv, out: (line: string) => void, err: (line: string) => void): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { 'read-only-ack': { type: 'boolean', default: false } } });
  if (!values['read-only-ack']) {
    err('[mail:effect] refusing without --read-only-ack (this script only reads; the flag says you know which database it points at).');
    return 2;
  }
  const url = env.DATABASE_URL;
  if (!url) {
    err('[mail:effect] DATABASE_URL is not set.');
    return 2;
  }
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const now = new Date();
    const input = await prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        return readEffectInput(tx as unknown as Tx);
      },
      { timeout: REPORT_TIMEOUT_MS },
    );
    for (const line of formatEffectTable(effectTable({ ...input, now }), now)) out(line);
    return 0;
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  runMailEffect(process.argv.slice(2), process.env, (l) => console.log(l), (l) => console.error(l)).then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error(`[mail:effect] failed: ${error instanceof Error ? error.name : 'error'}`);
      process.exit(1);
    },
  );
}
