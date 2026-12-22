import { normaliseEmail, num, str, bool, type Reader, guarded } from '../census/core.js';
import { collectMtb3a, type Mtb3aCensus } from '../census/mtb3a.js';
import type { IdentityUser } from './identity-api.js';

/**
 * Account transfer (docs/operations/account-transfer-mtb3a.md): which MTB3A person becomes which Identity account.
 * `planTransfer` is pure: people, links and what Identity already holds in, one state per person out. The plan file
 * holds addresses and stays outside every repository; counts are the only thing printed.
 */
export type TransferState = 'DISABLED' | 'ALREADY_LINKED' | 'LINK_EXISTING' | 'CONFLICT' | 'IMPORTABLE_VERIFIED' | 'NEEDS_CLAIM';
export type TransferFlag = 'passkey' | 'passwordUnknown' | 'twoFactor' | 'operator' | 'personalOnly' | 'owner' | 'unclaimedAccountant';

export interface TransferPerson {
  userId: string; email: string; displayName: string; status: string; emailVerified: boolean; hasPassword: boolean;
  passwordChosen: boolean; passkeys: number; twoFactor: string | null; isOperator: boolean; provisioned: boolean;
}
export interface IdentityLink { userId: string; uid: string }

export interface TransferEntry {
  userId: string; email: string; displayName: string; state: TransferState;
  /** The Identity uid the person ends on; null for DISABLED and CONFLICT. */
  uid: string | null;
  /** Create the Identity user (no password). */
  provision: boolean;
  /** Write the barmajiyat_identities row (proof OPERATOR). Only for an address MTB3A verified. */
  preLink: boolean;
  flags: TransferFlag[];
  /** An organisation the link's audit line is written under (the personal profile, else any membership); null = none. */
  auditOrgId: string | null;
  conflict?: 'UID_LINKED_TO_OTHER_PERSON' | 'PERSON_LINKED_TO_OTHER_UID' | 'IDENTITY_ADDRESS_UNVERIFIED' | 'UID_HELD_BY_OTHER_ADDRESS';
}

export interface TransferPlan {
  generatedAt: string;
  entries: TransferEntry[];
  counts: { people: number; byState: Record<string, number>; flags: Record<string, number>; provision: number; preLink: number; owners: number };
}

export interface PlanInput {
  people: readonly TransferPerson[];
  census: Pick<Mtb3aCensus, 'orgs' | 'memberships'>;
  links: readonly IdentityLink[];
  /** What Identity already holds, by normalised address. */
  identityByEmail: ReadonlyMap<string, IdentityUser>;
  /** What Identity holds under the uid a person would get (their MTB3A user id). */
  identityByUid: ReadonlyMap<string, IdentityUser>;
  now: Date;
}

const tally = <T>(items: readonly T[], by: (t: T) => string | string[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const i of items) for (const k of [by(i)].flat()) out[k] = (out[k] ?? 0) + 1;
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
};

export function planTransfer(input: PlanInput): TransferPlan {
  const { census } = input;
  const byUid = new Map(input.links.map((l) => [l.uid, l.userId]));
  const byUser = new Map(input.links.map((l) => [l.userId, l.uid]));
  const businesses = new Set(census.orgs.filter((o) => o.profileType === 'BUSINESS').map((o) => o.organizationId));
  const ownerIds = new Set<string>([
    ...census.orgs.filter((o) => o.profileType === 'BUSINESS' && o.ownerUserId).map((o) => o.ownerUserId as string),
    ...census.memberships.filter((m) => m.role === 'OWNER' && businesses.has(m.organizationId)).map((m) => m.userId),
  ]);
  const personalOrg = new Map(census.orgs.filter((o) => o.personalOwnerUserId).map((o) => [o.personalOwnerUserId as string, o.organizationId]));

  const entries: TransferEntry[] = input.people.map((p) => {
    const mine = census.memberships.filter((m) => m.userId === p.userId);
    const flags: TransferFlag[] = [];
    if (p.passkeys > 0) flags.push('passkey');
    if (!p.passwordChosen) flags.push('passwordUnknown');
    if (p.twoFactor) flags.push('twoFactor');
    if (p.isOperator) flags.push('operator');
    if (!mine.some((m) => businesses.has(m.organizationId))) flags.push('personalOnly');
    if (ownerIds.has(p.userId)) flags.push('owner');
    if (!p.hasPassword && p.provisioned) flags.push('unclaimedAccountant');
    const base = { userId: p.userId, email: p.email, displayName: p.displayName, flags, auditOrgId: personalOrg.get(p.userId) ?? mine[0]?.organizationId ?? null };
    const done = (state: TransferState, uid: string | null, provision: boolean, preLink: boolean, conflict?: TransferEntry['conflict']): TransferEntry => ({ ...base, state, uid, provision, preLink, ...(conflict ? { conflict } : {}) });

    if (p.status !== 'ACTIVE') return done('DISABLED', null, false, false);
    const linkedUid = byUser.get(p.userId);
    if (linkedUid) return done('ALREADY_LINKED', linkedUid, false, false);

    const hit = input.identityByEmail.get(p.email);
    if (hit) {
      const holder = byUid.get(hit.uid);
      if (holder && holder !== p.userId) return done('CONFLICT', null, false, false, 'UID_LINKED_TO_OTHER_PERSON');
      if (!hit.emailVerified) return done('CONFLICT', null, false, false, 'IDENTITY_ADDRESS_UNVERIFIED');
      // Identity vouches for the mailbox: a pre-link rests on MTB3A's own verification as well (both sides, ADR-711 d5).
      if (hit.uid === p.userId) return done(p.emailVerified ? 'IMPORTABLE_VERIFIED' : 'NEEDS_CLAIM', hit.uid, false, p.emailVerified);
      return done('LINK_EXISTING', hit.uid, false, p.emailVerified);
    }
    const taken = input.identityByUid.get(p.userId);
    if (taken) return done('CONFLICT', null, false, false, 'UID_HELD_BY_OTHER_ADDRESS');
    return p.emailVerified ? done('IMPORTABLE_VERIFIED', p.userId, true, true) : done('NEEDS_CLAIM', p.userId, true, false);
  });

  // Owners first, the operator account last: the order the batch is applied and the order people are contacted.
  const rank = (e: TransferEntry): number => (e.flags.includes('operator') ? 2 : e.flags.includes('owner') ? 0 : 1);
  entries.sort((a, b) => rank(a) - rank(b) || a.userId.localeCompare(b.userId));
  return {
    generatedAt: input.now.toISOString(),
    entries,
    counts: {
      people: entries.length,
      byState: tally(entries, (e) => e.state),
      flags: tally(entries, (e) => e.flags),
      provision: entries.filter((e) => e.provision).length,
      preLink: entries.filter((e) => e.preLink).length,
      owners: entries.filter((e) => e.flags.includes('owner')).length,
    },
  };
}

/** Read only. `displayName` and `provisionedAt` are not in the census, so this is its own query; the guard is the census's. */
export const TRANSFER_QUERIES = {
  people: `SELECT u."id", u."email", u."displayName", u."status"::text AS "status", (u."emailVerifiedAt" IS NOT NULL) AS "emailVerified",
    (u."passwordHash" IS NOT NULL) AS "hasPassword", u."passwordChosen", (u."operatorAt" IS NOT NULL) AS "isOperator",
    (u."provisionedAt" IS NOT NULL) AS "provisioned", (SELECT count(*) FROM "passkeys" p WHERE p."userId" = u."id") AS "passkeys",
    (SELECT t."method"::text FROM "two_factor" t WHERE t."userId" = u."id") AS "twoFactor" FROM "users" u ORDER BY u."id"`,
  links: `SELECT "userId", "uid" FROM "barmajiyat_identities"`,
} as const;

export async function readTransferInputs(inner: Reader, now: Date): Promise<{ people: TransferPerson[]; links: IdentityLink[]; census: Mtb3aCensus }> {
  const db = guarded(inner);
  const [people, links, census] = await Promise.all([db.rows(TRANSFER_QUERIES.people), db.rows(TRANSFER_QUERIES.links), collectMtb3a(inner, now)]);
  return {
    census,
    links: links.map((r) => ({ userId: str(r.userId), uid: str(r.uid) })),
    people: people.map((r) => ({
      userId: str(r.id), email: normaliseEmail(str(r.email)), displayName: str(r.displayName), status: str(r.status), emailVerified: bool(r.emailVerified),
      hasPassword: bool(r.hasPassword), passwordChosen: bool(r.passwordChosen), passkeys: num(r.passkeys), twoFactor: r.twoFactor == null ? null : str(r.twoFactor),
      isOperator: bool(r.isOperator), provisioned: bool(r.provisioned),
    })),
  };
}
