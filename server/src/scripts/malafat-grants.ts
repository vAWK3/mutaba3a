import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { isMalafatGrant, MALAFAT_GRANTED_BY, malafatGrantOf, resolveEntitlement, type Entitlement } from '../billing/entitlement.js';
import { profileOwnerOf } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-2812: the grant every business connected to Malafat gets before MALAFAT_PAYS goes on, so it has the same access
 * before and after. It has no end: its 14 days are counted only once payments are open and billing runs through Barmajiyat.
 *
 *   DATABASE_URL=… npm run billing:malafat-grants                                          # dry run: counts, writes nothing
 *   DATABASE_URL=… npm run billing:malafat-grants -- --apply --connected-before 2027-01-20T09:00:00Z
 *   DATABASE_URL=… npm run billing:malafat-grants -- --check                               # before the switch: the grants as they are
 *   DATABASE_URL=… npm run billing:malafat-grants -- --check --connected-before <the switch's moment>   # after it
 *
 * Every run ends with how many connected businesses have no grant running now, by kind: MALAFAT_PAYS may go on only at 0.
 * With `--connected-before`, one that connected later is not in that count: it never had MTB3A free.
 * `--check` exits 3 when a connected business has no grant or would have less, and when none is connected (the wrong database). `--connected-before` is the moment MALAFAT_PAYS goes on: a business connected later gets nothing. Re-running is safe: a
 * business that has, or ever had, this grant is left alone, so an ended one never comes back. Output is counts only.
 */
export interface ConnectedBusiness { organizationId: string; connectedAt: Date }

export interface MalafatGrantsDeps {
  store: Pick<LedgerStore, 'billing' | 'organizations'>;
  /** Every business connected to Malafat now. */
  connected: () => Promise<ConnectedBusiness[]>;
  now: Date;
  out: (line: string) => void;
}

/** `noOwner`: nobody in MTB3A owns it. `starter`: its owner has no plan or trial running, so it would be on the free Starter, or read-only after a plan that ended. `own`: a plan or trial of its own. */
export type BusinessKind = 'noOwner' | 'starter' | 'own';
export type KindCount = { connected: number; withoutGrant: number };

export interface MalafatGrantsResult { connected: number; had: number; later: number; toGrant: number; granted: number; same: number; different: number; kinds: Record<BusinessKind, KindCount>; withoutGrant: number }

/** One id per business: of two runs at once, the second fails instead of giving a second grant. */
const grantIdOf = (organizationId: string): string => createHash('sha256').update(`${MALAFAT_GRANTED_BY}:${organizationId}`).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*$/, '$1-$2-4$3-8$4-$5');

const PAGE = 200;
const TAG = '[malafat-grants]';

export async function runMalafatGrants(deps: MalafatGrantsDeps, options: { apply: boolean; connectedBefore: Date | null; /** Count only the grants that exist, never the ones it would make. */ check?: boolean }): Promise<MalafatGrantsResult> {
  const { store, now, out } = deps;
  const all = await deps.connected();
  const result: MalafatGrantsResult = { connected: all.length, had: 0, later: 0, toGrant: 0, granted: 0, same: 0, different: 0, kinds: { noOwner: { connected: 0, withoutGrant: 0 }, starter: { connected: 0, withoutGrant: 0 }, own: { connected: 0, withoutGrant: 0 } }, withoutGrant: 0 };
  for (let i = 0; i < all.length; i += PAGE) {
    const page = all.slice(i, i + PAGE);
    const ids = page.map((c) => c.organizationId);
    const [{ grants }, organizations] = await Promise.all([store.billing.factsFor({ ownerUserIds: [], organizationIds: ids }), store.organizations.getByIds(ids)]);
    const byId = new Map(organizations.map((o) => [o.id, o]));
    for (const { organizationId, connectedAt } of page) {
      if (grants.some((g) => g.organizationId === organizationId && g.grantedBy === MALAFAT_GRANTED_BY)) { result.had += 1; continue; }
      if (options.connectedBefore && connectedAt >= options.connectedBefore) { result.later += 1; continue; }
      result.toGrant += 1;
      if (!options.apply) continue;
      const id = grantIdOf(organizationId);
      const reason = 'MTB3A free with Malafat before it was sold separately';
      await store.billing.createGrant({
        id, userId: null, organizationId, tier: 'FIRM', reason, expiresAt: null, grantedBy: MALAFAT_GRANTED_BY, at: now,
        audit: [{ organizationId, actorType: 'ADMIN', actorId: null, action: 'billing.grant_created', entityType: 'entitlement_grant', entityId: id, metadata: { organizationId, tier: 'FIRM', reason, expiresAt: null }, requestId: null }],
      });
      result.granted += 1;
    }
    await compare(page.flatMap((c) => byId.get(c.organizationId) ?? []));
  }

  /** What each business has with the switch off and with it on, from the grants as they are now (a dry run adds the ones it would make). */
  async function compare(organizations: readonly Organization[]): Promise<void> {
    const owners = [...new Set(organizations.flatMap((o) => profileOwnerOf(o) ?? []))];
    const facts = await store.billing.factsFor({ ownerUserIds: owners, organizationIds: organizations.map((o) => o.id) });
    const at = new Map(all.map((c) => [c.organizationId, c.connectedAt]));
    for (const o of organizations) {
      const planned = !options.apply && !options.check && !facts.grants.some((g) => g.organizationId === o.id && g.grantedBy === MALAFAT_GRANTED_BY) && !(options.connectedBefore && at.get(o.id)! >= options.connectedBefore);
      const grants = planned ? [...facts.grants, { userId: null, organizationId: o.id, tier: 'FIRM' as const, expiresAt: null, revokedAt: null, grantedBy: MALAFAT_GRANTED_BY }] : facts.grants;
      const profile = { organizationId: o.id, ownerUserId: profileOwnerOf(o), malafatConnected: true, business: o.ownerUserId !== null && o.personalOwnerUserId === null };
      const answer = (malafatPays: boolean) => resolveEntitlement(profile, { ...facts, grants }, now, { starter: store.billing.starterPlan, pilotEnd: store.billing.pilotEnd, malafatPays });
      if (sameAccess(answer(false), answer(true))) result.same += 1;
      else result.different += 1;

      // Without the grant and with the free plan on, whatever this run's environment says: which kind of business it is.
      const alone = resolveEntitlement(profile, { ...facts, grants: facts.grants.filter((g) => !isMalafatGrant(g)) }, now, { starter: true, pilotEnd: store.billing.pilotEnd, malafatPays: true });
      const kind = result.kinds[profile.ownerUserId === null ? 'noOwner' : alone.source !== 'STARTER' && (alone.state === 'ACTIVE' || alone.state === 'GRACE') ? 'own' : 'starter'];
      kind.connected += 1;
      // The grants in the database, never the ones a dry run would make.
      if (malafatGrantOf(o.id, facts.grants, now) || (options.connectedBefore && at.get(o.id)! >= options.connectedBefore)) continue;
      kind.withoutGrant += 1;
      result.withoutGrant += 1;
    }
  }

  out(`${TAG} connected to Malafat: ${result.connected}`);
  out(`${TAG} have or had the grant: ${result.had}; connected later: ${result.later}; ${options.apply ? `granted: ${result.granted}` : `${options.check ? 'without it' : 'would be granted'}: ${result.toGrant}`}`);
  out(`${TAG} same access with MALAFAT_PAYS on: ${result.same}; different: ${result.different}`);
  if (!options.apply) out(`${TAG} dry run: nothing written.`);
  const line = (label: string, { connected, withoutGrant }: KindCount) => out(`${TAG} ${label}: ${connected}; without a grant: ${withoutGrant}`);
  line('no owner in MTB3A', result.kinds.noOwner);
  line('owner with no plan or trial (free Starter)', result.kinds.starter);
  line('owner with a plan or trial', result.kinds.own);
  out(`${TAG} firms without a grant: ${result.withoutGrant}`);
  return result;
}

/** 3 stops the release: a business that wasn't connected too late would lose something, or there is nothing to check. */
export function exitCodeOf(result: MalafatGrantsResult, check: boolean): 0 | 3 {
  return result.different > result.later || (check && (result.withoutGrant > 0 || result.connected === 0)) ? 3 : 0;
}

const sameAccess = (a: Entitlement, b: Entitlement) => a.state === b.state && a.source === b.source && a.tier === b.tier;

async function main(argv: string[]): Promise<number> {
  const { values } = parseArgs({ args: argv, options: { apply: { type: 'boolean', default: false }, check: { type: 'boolean', default: false }, 'connected-before': { type: 'string' } } });
  const before = values['connected-before'];
  const connectedBefore = before === undefined ? null : new Date(before);
  if ((connectedBefore && Number.isNaN(connectedBefore.getTime())) || (values.apply && (!connectedBefore || values.check))) {
    console.error('usage: npm run billing:malafat-grants -- [--connected-before <ISO time>] [--apply | --check]   (--apply needs --connected-before)');
    return 2;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error(`${TAG} DATABASE_URL is required (npm run db:proxy)`);
    return 2;
  }
  const [{ PrismaClient }, { PrismaLedgerStore }] = await Promise.all([import('@prisma/client'), import('../repositories/prisma.js')]);
  const prisma = new PrismaClient({ datasources: { db: { url } }, errorFormat: 'minimal' });
  try {
    const result = await runMalafatGrants(
      {
        // Reads plans on the shared bill and pilots too, so a business is counted under the right kind.
        store: new PrismaLedgerStore(prisma, { billingEngine: true, pilotEnd: true }),
        connected: () => prisma.integration.findMany({ where: { provider: 'MALAFAT', status: 'CONNECTED' }, select: { organizationId: true, connectedAt: true }, orderBy: [{ connectedAt: 'asc' }, { id: 'asc' }] }),
        now: new Date(),
        out: (line) => console.log(line),
      },
      { apply: values.apply ?? false, connectedBefore, check: values.check ?? false },
    );
    return exitCodeOf(result, values.check ?? false);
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
