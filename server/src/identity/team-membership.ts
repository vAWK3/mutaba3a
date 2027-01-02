import { createHmac } from 'node:crypto';
import type { Redis } from '@upstash/redis';
import type { TeamClient, TeamMemberStatus, TeamRole, TeamSource } from './team-client.js';

/**
 * BAR-66 (ADR-711 d10): is this person a member of this business, by uid, within the one-minute budget and the outage
 * grace. MTB3A never holds the person's Identity token (ADR-719 d1), so the Team service is read by uid with the key.
 *
 *  - An answer is fresh for 60 s from its fetch.
 *  - When the Team service errs, the last ACTIVE answer still serves until 600 s from its fetch, then the business is
 *    refused (UNAVAILABLE). REMOVED, INVITED and "no row" are never served from grace: an error after them refuses.
 *  - Only TEAM-source businesses ask (BAR-46 AC4): MIRROR and LEGACY answer from MTB3A's own memberships and never call.
 *
 * Entries live in Upstash (shared by every Cloud Run instance) under an HMAC of org and uid, so Upstash holds no id
 * (as the rate limits do, ADR-550), and in this process as a fallback when Upstash is unset or doesn't answer.
 * The access path asks it through team-access.ts (MUT-1893).
 */
export type MembershipAnswer = TeamMemberStatus | 'UNKNOWN';
export type MembershipVerdict = MembershipAnswer | 'UNAVAILABLE';
export type BusinessTeamSource = 'TEAM' | 'MIRROR' | 'LEGACY';

export const FRESH_SECONDS = 60;
export const GRACE_SECONDS = 600;
/** BAR-69: an entry outlives the grace so a TEAM business is still known as TEAM when the service is down past it. */
export const ENTRY_TTL_SECONDS = 86_400;

/** BAR-69: `source` is the business's Team source when the Team knows the row (null for no team or no row). */
export interface CachedMembership { answer: MembershipAnswer; fetchedAt: number; source?: TeamSource | null; role?: TeamRole | null; rejoinedAt?: string | null }

export interface MembershipCacheStore {
  get(key: string): Promise<CachedMembership | null>;
  set(key: string, entry: CachedMembership, ttlSeconds: number): Promise<void>;
}

export interface MembershipCheck {
  verdict: MembershipVerdict;
  /** True when the answer came from the outage grace (the Team service didn't answer). */
  stale: boolean;
  /** BAR-69: the business's Team source as last known; null when unknown (no team, no row, or nothing cached). */
  source: TeamSource | null;
  /** MUT-2505: the person's team role as last known; null or absent when there is no row or it isn't cached. */
  role?: TeamRole | null;
  /** MUT-2781: when the person last joined again after a removal (Team 0.30.0); null or absent otherwise. */
  rejoinedAt?: string | null;
}

/** In-process store: the fallback, and the whole cache where Upstash isn't configured (dev, tests). */
export function createLocalMembershipStore(now: () => number = Date.now, maxEntries = 10_000): MembershipCacheStore {
  const entries = new Map<string, { entry: CachedMembership; expiresAt: number }>();
  return {
    async get(key) {
      const hit = entries.get(key);
      if (!hit) return null;
      if (hit.expiresAt <= now()) {
        entries.delete(key);
        return null;
      }
      return hit.entry;
    },
    async set(key, entry, ttlSeconds) {
      if (entries.size >= maxEntries && !entries.has(key)) entries.delete(entries.keys().next().value!);
      entries.set(key, { entry, expiresAt: now() + ttlSeconds * 1000 });
    },
  };
}

const UPSTASH_TIMEOUT_MS = 1_500;

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('upstash timed out')), UPSTASH_TIMEOUT_MS); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Upstash store (REST, no connection to hold). Throws when Upstash doesn't answer; the layered store falls back. */
export function createUpstashMembershipStore(redis: Pick<Redis, 'get' | 'set'>): MembershipCacheStore {
  return {
    async get(key) {
      const value = await withTimeout(redis.get<CachedMembership>(key));
      return value && typeof value === 'object' && typeof value.fetchedAt === 'number' ? value : null;
    },
    async set(key, entry, ttlSeconds) {
      await withTimeout(redis.set(key, entry, { ex: ttlSeconds }));
    },
  };
}

/** Shared first, this process as the fallback: every write lands in both, a read falls back when Upstash errs. */
export function createLayeredMembershipStore(options: { shared: MembershipCacheStore | null; local: MembershipCacheStore; onSharedError?: (error: unknown) => void }): MembershipCacheStore {
  const { shared, local } = options;
  const failed = (error: unknown) => options.onSharedError?.(error);
  return {
    async get(key) {
      if (shared) {
        try {
          const hit = await shared.get(key);
          if (hit) return hit;
        } catch (error) {
          failed(error);
        }
      }
      return local.get(key);
    },
    async set(key, entry, ttlSeconds) {
      await local.set(key, entry, ttlSeconds);
      if (!shared) return;
      try {
        await shared.set(key, entry, ttlSeconds);
      } catch (error) {
        failed(error);
      }
    },
  };
}

export function membershipCacheKey(pepper: string, orgId: string, uid: string): string {
  return `mtb3a:team:m:${createHmac('sha256', pepper).update(`${orgId}\0${uid}`).digest('hex').slice(0, 32)}`;
}

export interface TeamMembershipChecker {
  /** The Team answer for a TEAM-source business, cached as above. */
  check(orgId: string, uid: string): Promise<MembershipCheck>;
  /** The access path's entry: MIRROR and LEGACY businesses get null and never reach the Team service. */
  forAccess(source: BusinessTeamSource, orgId: string, uid: string): Promise<MembershipCheck | null>;
  /** MUT-2891: asks the Team service now, for a write. No cached answer and no outage grace: silent is UNAVAILABLE. */
  fresh(orgId: string, uid: string): Promise<MembershipCheck>;
  /** After a change made here: the next check asks the Team service again. */
  forget(orgId: string, uid: string): Promise<void>;
}

/** Carried only when the team says the person joined again. */
const joined = (rejoinedAt: string | null | undefined): { rejoinedAt?: string } => (rejoinedAt ? { rejoinedAt } : {});

export function createTeamMembershipChecker(options: {
  client: Pick<TeamClient, 'memberOf'>;
  store: MembershipCacheStore;
  pepper: string;
  now?: () => number;
  logger?: { warn(fields: object, message: string): void };
}): TeamMembershipChecker {
  const { client, store, pepper, logger } = options;
  const clock = options.now ?? Date.now;
  const ageSeconds = (entry: CachedMembership) => (clock() - entry.fetchedAt) / 1000;

  /** The Team service's answer now, kept for the next check. */
  const ask = async (key: string, orgId: string, uid: string): Promise<MembershipCheck> => {
    // Aged from when it was asked, so a slow answer never stretches the minute. No row (404 ORG_NOT_FOUND or NOT_A_MEMBER,
    // Team 0.6.0) ends access at once: it replaces a cached ACTIVE and is never served from grace.
    const askedAt = clock();
    const row = await client.memberOf(orgId, uid);
    const entry: CachedMembership = { answer: row ? row.status : 'UNKNOWN', fetchedAt: askedAt, source: row?.source ?? null, role: row?.role ?? null, ...joined(row?.rejoined?.at) };
    await store.set(key, entry, ENTRY_TTL_SECONDS);
    return { verdict: entry.answer, stale: false, source: entry.source ?? null, role: entry.role ?? null, ...joined(entry.rejoinedAt) };
  };

  const check = async (orgId: string, uid: string): Promise<MembershipCheck> => {
    const key = membershipCacheKey(pepper, orgId, uid);
    const cached = await store.get(key);
    if (cached && ageSeconds(cached) < FRESH_SECONDS) return { verdict: cached.answer, stale: false, source: cached.source ?? null, role: cached.role ?? null, ...joined(cached.rejoinedAt) };
    try {
      return await ask(key, orgId, uid);
    } catch (error) {
      const graced = cached?.answer === 'ACTIVE' && ageSeconds(cached) < GRACE_SECONDS;
      logger?.warn({ graced, error: error instanceof Error ? error.message : String(error) }, 'team service did not answer a membership check');
      const source = cached?.source ?? null;
      return graced ? { verdict: 'ACTIVE', stale: true, source, role: cached.role ?? null, ...joined(cached.rejoinedAt) } : { verdict: 'UNAVAILABLE', stale: false, source };
    }
  };

  return {
    check,
    async fresh(orgId, uid) {
      try {
        return await ask(membershipCacheKey(pepper, orgId, uid), orgId, uid);
      } catch (error) {
        logger?.warn({ graced: false, error: error instanceof Error ? error.message : String(error) }, 'team service did not answer a membership check');
        return { verdict: 'UNAVAILABLE', stale: false, source: null };
      }
    },
    async forAccess(source, orgId, uid) {
      return source === 'TEAM' ? check(orgId, uid) : null;
    },
    async forget(orgId, uid) {
      await store.set(membershipCacheKey(pepper, orgId, uid), { answer: 'UNKNOWN', fetchedAt: 0, source: null }, FRESH_SECONDS);
    },
  };
}
