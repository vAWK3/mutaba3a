import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { addDays, dayOf, startOfDay } from '../billing/engine/contract/calendar.js';
import { MALAFAT_GRANTED_BY, resolveEntitlement } from '../billing/entitlement.js';
import { profileOwnerOf } from '../personal-profile.js';
import type { LedgerStore } from '../repositories/ports.js';

/**
 * MAL-1943: the last day of MTB3A free with Malafat (the grants of MUT-2812), for the firms Malafat is about to tell.
 *
 *   DATABASE_URL=… npm run billing:malafat-grants-end -- --file ends.txt                                    # dry run: counts
 *   DATABASE_URL=… npm run billing:malafat-grants-end -- --file ends.txt --apply --confirmed confirmed.txt
 *   DATABASE_URL=… npm run billing:malafat-grants-end -- --file untold.txt --undo [--apply]                 # takes that end off again
 *
 * Malafat's `pnpm billing:notice` writes both files it reads: `last-day YYYY-MM-DD`, then one Malafat firm id a line. The
 * confirmed file it writes back has only the firms whose free use really ends that day, and Malafat tells no other. So a
 * firm is left as it is, and out of that file, when it has no such grant, one that ends another day, or MTB3A by
 * something else: a plan it or its owner pays for, or another grant that lasts beyond that day. Re-running changes nothing and confirms the same firms. Output is counts only.
 *
 * When it stops halfway, run the same file again. To move the day instead, take the ends off first: --undo --apply with the same file.
 */
export const NOTICE_DAYS = 14;

export interface MalafatGrantsEndResult {
  firms: number;
  /** End (or, undoing, no longer end) that day: changed now, and already so. A dry run counts what it would do. */
  changed: number;
  already: number;
  /** Left alone. */
  anotherDay: number;
  /** On after that day all the same. */
  staysOn: number;
  without: number;
  /** Changed or already so. */
  confirmed: string[];
}

export async function runMalafatGrantsEnd(
  deps: { store: Pick<LedgerStore, 'billing' | 'integrations' | 'organizations' | 'entitlements'>; now: Date; out: (line: string) => void },
  options: { lastDay: string; firms: readonly string[]; apply: boolean; undo?: boolean },
): Promise<MalafatGrantsEndResult> {
  const { store, now, out } = deps;
  const earliest = addDays(dayOf(now), NOTICE_DAYS);
  if (!options.undo && options.lastDay < earliest) throw new Error(`The last day must be ${earliest} or later: ${NOTICE_DAYS} days' notice`);
  // On through the whole last day.
  const end = startOfDay(addDays(options.lastDay, 1));
  const ids = [...new Set(options.firms)];
  const result: MalafatGrantsEndResult = { firms: ids.length, changed: 0, already: 0, anotherDay: 0, staysOn: 0, without: 0, confirmed: [] };

  /** Whether MTB3A is on without the Malafat grant: paid for now, or by anything at all once that day is over. */
  const staysOn = async (organizationId: string): Promise<boolean> => {
    const [organization] = await store.organizations.getByIds([organizationId]);
    if (!organization) return true;
    const owner = profileOwnerOf(organization);
    const [facts, rows] = await Promise.all([
      store.billing.factsFor({ ownerUserIds: owner ? [owner] : [], organizationIds: [organizationId] }),
      store.entitlements.liveRows(organizationId),
    ]);
    if (rows.some((r) => r.key.startsWith('mtb3a.') && r.revokedAt === null && (r.endsAt === null || r.endsAt > end))) return true;
    const profile = { organizationId, ownerUserId: owner, malafatConnected: false, business: organization.ownerUserId !== null && organization.personalOwnerUserId === null };
    const at = (when: Date) => resolveEntitlement(profile, facts, when, { starter: false, pilotEnd: store.billing.pilotEnd });
    const [today, after] = [at(now), at(end)];
    const on = (e: typeof today) => e.state === 'ACTIVE' || e.state === 'GRACE';
    return on(after) || (on(today) && (today.source === 'STRIPE' || today.source === 'ORGANIZATION'));
  };

  for (const firmId of ids) {
    const integration = await store.integrations.findByProviderAndTenant('MALAFAT', firmId);
    const live = integration ? (await store.billing.listGrants({ organizationId: integration.organizationId })).filter((g) => !g.revokedAt) : [];
    const grant = live.find((g) => g.grantedBy === MALAFAT_GRANTED_BY);
    if (!integration || !grant) { result.without += 1; continue; }
    const ends = grant.expiresAt?.getTime() === end.getTime();
    if (!ends && grant.expiresAt) { result.anotherDay += 1; continue; }
    if (!options.undo && (await staysOn(integration.organizationId))) { result.staysOn += 1; continue; }
    if (options.undo ? !ends : ends) { result.already += 1; result.confirmed.push(firmId); continue; }
    const [from, to] = options.undo ? [end, null] : [null, end];
    const { organizationId } = integration;
    if (options.apply && !(await store.billing.setGrantEnd(grant.id, { from, to }, now, [
      { organizationId, actorType: 'ADMIN', actorId: null, action: options.undo ? 'billing.grant_end_cleared' : 'billing.grant_end_set', entityType: 'entitlement_grant', entityId: grant.id, metadata: { organizationId, expiresAt: to?.toISOString() ?? null }, requestId: null },
    ]))) { result.anotherDay += 1; continue; }
    result.changed += 1;
    result.confirmed.push(firmId);
  }
  const tag = '[malafat-grants-end]';
  const what = options.undo ? 'end taken off' : 'end set';
  out(`${tag} firms in the file: ${result.firms}`);
  out(`${tag} ${options.apply ? what : `would have their ${what}`}: ${result.changed}; already so: ${result.already}`);
  out(`${tag} left alone: ends another day ${result.anotherDay}; MTB3A stays on by something else ${result.staysOn}; without the free grant ${result.without}`);
  if (!options.apply) out(`${tag} dry run: nothing written.`);
  return result;
}

/** The file Malafat wrote: its day, then its firms. No firm is fine: only trials end then, and sending still needs the confirmed file. Null when it is anything else. */
export function readEndsFile(text: string): { lastDay: string; firms: string[] } | null {
  const [first = '', ...firms] = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const lastDay = /^last-day (\d{4}-\d{2}-\d{2})$/.exec(first)?.[1];
  return lastDay && firms.every((f) => /^[\w-]{1,128}$/.test(f)) ? { lastDay, firms } : null;
}

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { apply: { type: 'boolean', default: false }, undo: { type: 'boolean', default: false }, file: { type: 'string' }, confirmed: { type: 'string' } } });
  const ends = values.file ? readEndsFile(readFileSync(values.file, 'utf8')) : null;
  const { apply, undo, confirmed } = values;
  if (!ends || (apply && !undo && (!confirmed || existsSync(confirmed)))) {
    console.error('usage: npm run billing:malafat-grants-end -- --file <a file of Malafat\'s billing:notice> [--apply --confirmed <new file>] [--undo [--apply]]');
    return 2;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is required (npm run db:proxy)');
    return 2;
  }
  const [{ PrismaClient }, { PrismaLedgerStore }] = await Promise.all([import('@prisma/client'), import('../repositories/prisma.js')]);
  // Reads plans on the shared bill and pilots too. `minimal`: a database error names no id.
  const prisma = new PrismaClient({ errorFormat: 'minimal', datasources: { db: { url } } });
  try {
    const result = await runMalafatGrantsEnd({ store: new PrismaLedgerStore(prisma, { billingEngine: true, pilotEnd: true }), now: new Date(), out: (l) => console.log(l) }, { ...ends, apply, undo });
    if (apply && !undo) writeFileSync(confirmed!, [`confirmed ${ends.lastDay} ${new Date().toISOString()}`, ...result.confirmed, ''].join('\n'), { mode: 0o600 });
    // Undoing must leave nobody with an end they weren't told of.
    return undo && result.anotherDay > 0 ? 3 : 0;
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
