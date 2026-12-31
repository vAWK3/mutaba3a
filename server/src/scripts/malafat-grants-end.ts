import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { addDays, dayOf, startOfDay } from '../billing/engine/contract/calendar.js';
import { MALAFAT_GRANTED_BY } from '../billing/entitlement.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MAL-1943: the last day of MTB3A free with Malafat (the grants of MUT-2812), for the firms Malafat is about to tell.
 *
 *   DATABASE_URL=… npm run billing:malafat-grants-end -- --last-day 2027-02-20 --businesses firms.txt            # dry run: counts
 *   DATABASE_URL=… npm run billing:malafat-grants-end -- --last-day 2027-02-20 --businesses firms.txt --apply
 *
 * The file has one MTB3A business id a line, as Malafat's notice script writes it with the same day: a firm it doesn't
 * name (exempt, or with a price of its own) keeps its grant without an end. The day is at least 14 days ahead. A grant
 * that has an end already is left alone, so re-running changes nothing. Output is counts only.
 */
export const NOTICE_DAYS = 14;

export interface MalafatGrantsEndResult { businesses: number; toEnd: number; ended: number; hadEnd: number; without: number }

export async function runMalafatGrantsEnd(
  deps: { store: Pick<LedgerStore, 'billing'>; now: Date; out: (line: string) => void },
  options: { lastDay: string; businesses: readonly string[]; apply: boolean },
): Promise<MalafatGrantsEndResult> {
  const { store, now, out } = deps;
  const earliest = addDays(dayOf(now), NOTICE_DAYS);
  if (options.lastDay < earliest) throw new Error(`The last day must be ${earliest} or later: ${NOTICE_DAYS} days' notice`);
  // On through the whole last day.
  const expiresAt = startOfDay(addDays(options.lastDay, 1));
  const ids = [...new Set(options.businesses)];
  const result: MalafatGrantsEndResult = { businesses: ids.length, toEnd: 0, ended: 0, hadEnd: 0, without: 0 };
  for (const organizationId of ids) {
    const grants = (await store.billing.listGrants({ organizationId })).filter((g) => g.grantedBy === MALAFAT_GRANTED_BY && !g.revokedAt);
    const open = grants.find((g) => g.expiresAt === null);
    if (!open) {
      if (grants.length > 0) result.hadEnd += 1;
      else result.without += 1;
      continue;
    }
    result.toEnd += 1;
    if (!options.apply) continue;
    const done = await store.billing.setGrantEnd(open.id, expiresAt, now, [
      { organizationId, actorType: 'ADMIN', actorId: null, action: 'billing.grant_end_set', entityType: 'entitlement_grant', entityId: open.id, metadata: { organizationId, expiresAt: expiresAt.toISOString() }, requestId: null },
    ]);
    if (done) result.ended += 1;
  }
  const tag = '[malafat-grants-end]';
  out(`${tag} businesses in the file: ${result.businesses}`);
  out(`${tag} ${options.apply ? `end set: ${result.ended}` : `would get an end: ${result.toEnd}`}; had one: ${result.hadEnd}; without the free grant: ${result.without}`);
  if (!options.apply) out(`${tag} dry run: nothing written.`);
  return result;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { apply: { type: 'boolean', default: false }, 'last-day': { type: 'string' }, businesses: { type: 'string' } } });
  const lastDay = values['last-day'];
  if (!lastDay || !/^\d{4}-\d{2}-\d{2}$/.test(lastDay) || !values.businesses) {
    console.error('usage: npm run billing:malafat-grants-end -- --last-day <YYYY-MM-DD> --businesses <file> [--apply]');
    return 2;
  }
  const businesses = readFileSync(values.businesses, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  if (businesses.length === 0 || !businesses.every((b) => UUID.test(b))) {
    console.error('The file must have one MTB3A business id a line, and at least one.');
    return 2;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required (npm run db:proxy)');
    return 2;
  }
  const [{ PrismaClient }, { PrismaLedgerStore }] = await Promise.all([import('@prisma/client'), import('../repositories/prisma.js')]);
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const result = await runMalafatGrantsEnd({ store: new PrismaLedgerStore(prisma), now: new Date(), out: (l) => console.log(l) }, { lastDay, businesses, apply: values.apply ?? false });
    // Malafat would tell a firm about a grant it doesn't have.
    return result.without > 0 ? 3 : 0;
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error: unknown) => {
    console.error(error);
    process.exit(1);
  });
}
