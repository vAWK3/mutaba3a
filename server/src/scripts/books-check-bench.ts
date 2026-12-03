import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { countsOf, runBooksCheck } from '../books-check/engine.js';
import { boundsFor, snapshotFromRows } from '../books-check/snapshot.js';
import { todayIn } from '../dates.js';
import type { BooksCheckSnapshotRows, Organization } from '../repositories/ports.js';
import { PrismaLedgerStore } from '../repositories/prisma.js';

/**
 * MUT-1060 real-data check (epic AC1, plan D16): the books check over one profile's real rows, offline.
 *
 *   pull: npm run db:run -- npx tsx src/scripts/books-check-bench.ts pull <organizationId> <outDir> [YYYY-MM-DD]
 *         reads the profile's rows in a READ ONLY session and writes <outDir>/rows.json. Use a directory outside the
 *         repo (receipt-bench/books-check/): the rows are a person's books and are never committed.
 *   run:  npx tsx src/scripts/books-check-bench.ts run <outDir>
 *         runs the engine on them and prints counts and each finding's rule, confidence, action and match kind; never
 *         an amount, a vendor or a document number.
 *
 * No FX fetch (the pull doesn't reach the provider): FX-only candidates show as `fxSkipped`.
 */
const [mode, ...args] = process.argv.slice(2);

const replacer = (_: string, v: unknown) => (typeof v === 'bigint' ? { $bigint: v.toString() } : v);
const reviver = (_: string, v: unknown) => (v && typeof v === 'object' && '$bigint' in v ? BigInt((v as { $bigint: string }).$bigint) : v);
const DATES = new Set(['createdAt', 'updatedAt', 'deletedAt', 'completedAt', 'approvedAt', 'readLeaseUntil', 'readRequestedAt', 'readFirstClaimedAt', 'aiReadLeaseUntil', 'aiReadRequestedAt', 'scanLeaseUntil', 'scanQueuedAt', 'scannedAt']);

async function pull(organizationId: string, outDir: string, today?: string): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (run through npm run db:run)');
  const readOnly = `${url}${url.includes('?') ? '&' : '?'}options=${encodeURIComponent('-c default_transaction_read_only=on')}`;
  const store = PrismaLedgerStore.connect(readOnly);
  try {
    const organization = await store.organizations.getById(organizationId);
    if (!organization) throw new Error('no such profile');
    const now = today ? new Date(`${today}T12:00:00Z`) : new Date();
    const rows = await store.booksCheck.snapshot(organizationId, boundsFor(todayIn(organization.timezone, now), now));
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'rows.json'), JSON.stringify({ organization, now: now.toISOString(), rows }, replacer));
    process.stdout.write(`pulled ${rows.receipts.length} receipts, ${rows.expenses.length} expenses, ${rows.conversions.length} conversions, ${rows.vendors.length} vendors\n`);
  } finally {
    await store.disconnect();
  }
}

function run(outDir: string): void {
  const raw = JSON.parse(readFileSync(join(outDir, 'rows.json'), 'utf8'), (k, v) => (DATES.has(k) && typeof v === 'string' ? new Date(v) : reviver(k, v))) as {
    organization: Organization;
    now: string;
    rows: BooksCheckSnapshotRows;
  };
  const now = new Date(raw.now);
  const snapshot = snapshotFromRows(raw.organization, raw.rows, todayIn(raw.organization.timezone, now), []);
  const started = performance.now();
  const { findings } = runBooksCheck(snapshot);
  const ms = Math.round(performance.now() - started);
  process.stdout.write(`${JSON.stringify({ ms, counts: countsOf(findings) })}\n`);
  for (const f of findings) process.stdout.write(`${f.rule} ${f.confidence} ${f.action} ${f.refs.candidates[0]?.amountMatch ?? '-'} candidates=${f.refs.candidates.length} receipts=${f.refs.receiptIds.length}\n`);
}

if (mode === 'pull' && args[0] && args[1]) await pull(args[0], args[1], args[2]);
else if (mode === 'run' && args[0]) run(args[0]);
else {
  process.stderr.write('usage: books-check-bench.ts pull <organizationId> <outDir> [YYYY-MM-DD] | run <outDir>\n');
  process.exit(2);
}
