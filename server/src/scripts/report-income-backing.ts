import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { todayFor } from '../agreements/compose.js';
import { incomeBackingFor } from '../income/amount-backing-load.js';
import type { IncomeBacking } from '../income/amount-backing.js';
import type { LedgerStore, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';

/**
 * MUT-2027: a read-only report of a profile's income backing (`npm run report:income-backing -- --org <uuid>`), in
 * place of a backfill: the state is derived on read, so there is nothing to write. Counts per currency, kind, state and
 * awaiting. Reads DATABASE_URL; writes nothing.
 */
const USAGE = 'usage: npm run report:income-backing -- --org <organization uuid>   (reads DATABASE_URL, writes nothing)';
const PAGE = 200;

export interface BackingTally {
  currency: string;
  kind: 'owed' | 'received';
  state: IncomeBacking['state'];
  awaiting: IncomeBacking['awaiting'];
  count: number;
}

/** The rows grouped and counted, sorted by currency, kind, state, awaiting. Pure. */
export function tallyBacking(rows: ReadonlyArray<{ currency: string; kind: 'owed' | 'received'; backing: IncomeBacking }>): BackingTally[] {
  const out = new Map<string, BackingTally>();
  for (const { currency, kind, backing } of rows) {
    const key = [currency, kind, backing.state, backing.awaiting ?? '-'].join('|');
    const row = out.get(key) ?? { currency, kind, state: backing.state, awaiting: backing.awaiting, count: 0 };
    out.set(key, { ...row, count: row.count + 1 });
  }
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
}

export async function incomeBackingReport(store: LedgerStore, organizationId: string, now: Date): Promise<BackingTally[] | null> {
  const organization = await store.organizations.getById(organizationId);
  if (!organization) return null;
  const today = todayFor(organization, now);
  const rows: Array<{ currency: string; kind: 'owed' | 'received'; backing: IncomeBacking }> = [];
  const collect = async (receivables: readonly ReceivableRecord[], payments: readonly PaymentRecord[]) => {
    const backing = await incomeBackingFor(store, organization, today, { receivables, payments });
    for (const r of receivables) {
      const b = backing.receivable(r);
      if ('backing' in b) rows.push({ currency: r.currency, kind: 'owed', backing: b.backing });
    }
    for (const p of payments) {
      const b = backing.payment(p);
      if ('backing' in b) rows.push({ currency: p.currency, kind: 'received', backing: b.backing });
    }
  };
  for (let cursor = null as Awaited<ReturnType<LedgerStore['receivables']['list']>>['nextCursor'], first = true; first || cursor; first = false) {
    const page = await store.receivables.list(organizationId, {}, { limit: PAGE, cursor });
    await collect(page.items, []);
    cursor = page.nextCursor;
  }
  for (let cursor = null as Awaited<ReturnType<LedgerStore['payments']['list']>>['nextCursor'], first = true; first || cursor; first = false) {
    const page = await store.payments.list(organizationId, {}, { limit: PAGE, cursor });
    await collect([], page.items);
    cursor = page.nextCursor;
  }
  return tallyBacking(rows);
}

export function formatTally(rows: readonly BackingTally[]): string {
  if (rows.length === 0) return 'No business income rows (a personal profile carries no backing).';
  const header = ['currency', 'kind', 'state', 'awaiting', 'count'];
  const lines = rows.map((r) => [r.currency, r.kind, r.state, r.awaiting ?? '-', String(r.count)]);
  const widths = header.map((h, i) => Math.max(h.length, ...lines.map((l) => l[i]!.length)));
  return [header, ...lines].map((l) => l.map((cell, i) => cell.padEnd(widths[i]!)).join('  ')).join('\n');
}

async function main(): Promise<number> {
  const { values } = parseArgs({ args: process.argv.slice(2), options: { org: { type: 'string' } } });
  const url = process.env.DATABASE_URL;
  if (!values.org || !url) {
    console.error(USAGE);
    return 2;
  }
  const { PrismaLedgerStore } = await import('../repositories/prisma.js');
  const store = PrismaLedgerStore.connect(url);
  try {
    const rows = await incomeBackingReport(store, values.org, new Date());
    if (!rows) {
      console.error('No such profile.');
      return 1;
    }
    console.log(formatTally(rows));
    return 0;
  } finally {
    await store.disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then((code) => process.exit(code), (e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
