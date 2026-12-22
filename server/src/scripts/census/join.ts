import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { assertOutsideRepo, normaliseEmail } from './core.js';
import type { Mtb3aCensus } from './mtb3a.js';

/**
 * BAR-43: joins the MTB3A file and the Malafat file by normalised email and answers the questions of BAR-38. Pure:
 * `joinCensus` takes the two parsed files and returns `report` (counts and flags only, safe for Jira and Confluence)
 * and `detail` (emails and ids, local only).
 *
 *   npm --prefix server run census:join -- --out <folder>   (reads mtb3a.json and malafat.json there; writes report.json, detail.json)
 */
export interface MalafatUser {
  tenantId: string; userId: string; email: string; role: string; isActive: boolean; isReadOnly: boolean; hasFirebaseUid: boolean;
  mfaEnabled: boolean; totp: boolean; emailOtp: boolean; hybrid: boolean; passkeys: number;
}
export interface MalafatCensus { source: 'malafat'; generatedAt: string; tenants: string[]; users: MalafatUser[] }

export interface SaderEmails { mtb3a: string; malafat: string }
export const SADER: SaderEmails = { mtb3a: 'sader@basel.ps', malafat: 'basel@sader-law.com' };

const count = <T>(items: readonly T[], by: (t: T) => string): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const i of items) out[by(i)] = (out[by(i)] ?? 0) + 1;
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
};
const dupes = <T>(items: readonly T[], key: (t: T) => string): Map<string, T[]> => {
  const m = new Map<string, T[]>();
  for (const i of items) m.set(key(i), [...(m.get(key(i)) ?? []), i]);
  return new Map([...m].filter(([, v]) => v.length > 1));
};

export function joinCensus(mtb3a: Mtb3aCensus, malafat: MalafatCensus, now: Date, sader: SaderEmails = SADER) {
  const mEmail = new Map(mtb3a.people.map((p) => [p.email, p]));
  const byId = new Map(mtb3a.people.map((p) => [p.userId, p]));
  const malafatUsers = malafat.users.map((u) => ({ ...u, email: normaliseEmail(u.email) }));
  const liveInvites = mtb3a.invitations.filter((i) => i.expiresAt !== null && new Date(i.expiresAt) > now);

  // businesses: the profiles with an owner (BUSINESS) and their OWNER members
  const owners = new Map<string, string[]>();
  for (const m of mtb3a.memberships) if (m.role === 'OWNER') owners.set(m.organizationId, [...(owners.get(m.organizationId) ?? []), m.userId]);
  const businesses = mtb3a.orgs.filter((o) => o.profileType === 'BUSINESS');
  const members = new Map<string, number>();
  for (const m of mtb3a.memberships) members.set(m.organizationId, (members.get(m.organizationId) ?? 0) + 1);
  const twoOwners = businesses.filter((b) => (owners.get(b.organizationId)?.length ?? 0) >= 2);

  // Malafat people that also have an MTB3A account, by verified-or-not email
  const inBoth = malafatUsers.filter((u) => mEmail.has(u.email));
  const bothVerified = inBoth.filter((u) => mEmail.get(u.email)?.emailVerified);
  const onlyMalafat = malafatUsers.filter((u) => !mEmail.has(u.email));

  // a seat linked to an MTB3A user whose MTB3A email is not the Malafat email: a different-email pair, known from the link only
  const linkedSeats = mtb3a.seats.filter((s) => s.userId && !s.removedAt);
  const differentEmailPairs = linkedSeats.filter((s) => byId.get(s.userId as string)?.email !== s.email);

  const malafatEmailDupes = dupes(malafatUsers, (u) => u.email); // the same address in two firms
  const sMtb3a = mEmail.get(normaliseEmail(sader.mtb3a));
  const sMalafat = malafatUsers.filter((u) => u.email === normaliseEmail(sader.malafat));
  const saderOwned = sMtb3a ? (mtb3a.orgs.filter((o) => (owners.get(o.organizationId) ?? []).includes(sMtb3a.userId))) : [];
  const saderLink = sMtb3a ? linkedSeats.filter((s) => s.userId === sMtb3a.userId) : [];

  const passkeyHolders = [
    ...mtb3a.people.filter((p) => p.passkeys > 0).map((p) => ({ app: 'mtb3a', email: p.email })),
    ...malafatUsers.filter((u) => u.passkeys > 0).map((u) => ({ app: 'malafat', email: u.email })),
  ];
  const saderEmails = new Set([normaliseEmail(sader.mtb3a), normaliseEmail(sader.malafat)]);

  const report = {
    generatedAt: now.toISOString(),
    inputs: { mtb3aGeneratedAt: mtb3a.generatedAt, malafatGeneratedAt: malafat.generatedAt },
    mtb3a: {
      people: mtb3a.people.length,
      byStatus: count(mtb3a.people, (p) => p.status),
      emailVerified: mtb3a.people.filter((p) => p.emailVerified).length,
      emailNotVerified: mtb3a.people.filter((p) => !p.emailVerified).length,
      noPassword: mtb3a.people.filter((p) => !p.hasPassword).length,
      operators: mtb3a.people.filter((p) => p.isOperator).length,
      passkeyHolders: mtb3a.people.filter((p) => p.passkeys > 0).length,
      twoFactor: count(mtb3a.people.filter((p) => p.twoFactor), (p) => p.twoFactor as string),
      profiles: count(mtb3a.orgs, (o) => o.profileType ?? 'NONE'),
      businessesByMemberCount: count(businesses, (b) => String(Math.min(members.get(b.organizationId) ?? 0, 6))),
      businessesWithTwoOrMoreOwners: twoOwners.length,
      businessesWithMemberSync: businesses.filter((b) => b.memberSynced).length,
      livePendingInvitations: liveInvites.length,
      expiredPendingInvitations: mtb3a.invitations.length - liveInvites.length,
      malafatSeats: {
        total: mtb3a.seats.length,
        linked: mtb3a.seats.filter((s) => s.userId && !s.removedAt).length,
        pending: mtb3a.seats.filter((s) => !s.userId && !s.removedAt).length,
        removed: mtb3a.seats.filter((s) => s.removedAt).length,
        tenantsBound: new Set(mtb3a.seats.filter((s) => s.organizationId).map((s) => s.tenantId)).size,
      },
    },
    malafat: {
      tenants: malafat.tenants.length,
      users: malafatUsers.length,
      active: malafatUsers.filter((u) => u.isActive).length,
      readOnly: malafatUsers.filter((u) => u.isReadOnly).length,
      byRole: count(malafatUsers, (u) => u.role),
      noFirebaseUid: malafatUsers.filter((u) => !u.hasFirebaseUid).length,
      mfaEnabled: malafatUsers.filter((u) => u.mfaEnabled).length,
      totp: malafatUsers.filter((u) => u.totp).length,
      emailOtp: malafatUsers.filter((u) => u.emailOtp).length,
      passkeyHolders: malafatUsers.filter((u) => u.passkeys > 0).length,
      hybridStaffAndGuest: malafatUsers.filter((u) => u.hybrid).length,
      sameEmailInTwoFirms: malafatEmailDupes.size,
    },
    overlap: {
      malafatUsersWithSameEmailInMtb3a: inBoth.length,
      ofThoseMtb3aEmailVerified: bothVerified.length,
      ofThoseMtb3aEmailNotVerified: inBoth.length - bothVerified.length,
      malafatUsersWithNoMtb3aAccount: onlyMalafat.length,
      linkedPairsWithDifferentEmails: differentEmailPairs.length,
      note: 'Malafat has no email-verified column: a row with a Firebase uid counts as proven by sign-in. One person with two emails is visible only where a Malafat seat links the two accounts; nothing is guessed.',
    },
    passkeys: {
      holdersTotal: passkeyHolders.length,
      holdersOutsideSader: passkeyHolders.filter((h) => !saderEmails.has(h.email)).length,
      onlySaderHoldsPasskeys: passkeyHolders.every((h) => saderEmails.has(h.email)),
    },
    sader: {
      mtb3aAccountFound: Boolean(sMtb3a),
      mtb3aAccountVerified: sMtb3a?.emailVerified ?? false,
      mtb3aOwnerOfProfiles: saderOwned.length,
      malafatAccountFound: sMalafat.length > 0,
      malafatAccountCount: sMalafat.length,
      malafatSeatLinkedToMtb3aAccount: saderLink.length > 0,
      malafatEmailHasItsOwnMtb3aAccount: mEmail.has(normaliseEmail(sader.malafat)),
      mtb3aMembershipsOfTheAccount: sMtb3a ? mtb3a.memberships.filter((m) => m.userId === sMtb3a.userId).length : 0,
    },
  };

  const detail = {
    twoOwnerBusinesses: twoOwners.map((b) => ({ organizationId: b.organizationId, owners: (owners.get(b.organizationId) ?? []).map((id) => byId.get(id)?.email ?? id) })),
    sameEmailInTwoFirms: [...malafatEmailDupes].map(([email, rows]) => ({ email, tenants: rows.map((r) => r.tenantId) })),
    malafatUsersWithNoMtb3aAccount: onlyMalafat.map((u) => ({ tenantId: u.tenantId, email: u.email, role: u.role })),
    differentEmailPairs: differentEmailPairs.map((s) => ({ tenantId: s.tenantId, malafatEmail: s.email, mtb3aEmail: byId.get(s.userId as string)?.email ?? null })),
    unverifiedMtb3aEmails: mtb3a.people.filter((p) => !p.emailVerified).map((p) => p.email),
    passkeyHolders,
  };
  return { report, detail };
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: { out: { type: 'string' } } });
  const out = resolve(values.out ?? join(homedir(), 'Work', '_census', 'bar-43'));
  assertOutsideRepo(out);
  const m = readJson<Mtb3aCensus>(join(out, 'mtb3a.json'));
  const f = readJson<MalafatCensus>(join(out, 'malafat.json'));
  if (m.source !== 'mtb3a' || f.source !== 'malafat') throw new Error('census: the two files are not an mtb3a.json and a malafat.json');
  const { report, detail } = joinCensus(m, f, new Date());
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 2));
  writeFileSync(join(out, 'detail.json'), JSON.stringify(detail, null, 2), { mode: 0o600 });
  console.log(`[census] report.json (counts only, safe to paste) and detail.json (personal data, keep local) written to ${out}`);
}
