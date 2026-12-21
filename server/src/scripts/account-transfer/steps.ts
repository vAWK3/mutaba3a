import { guarded, num, str, type Reader } from '../census/core.js';
import type { IdentityApi, TransferManifest } from './identity-api.js';
import type { IdentityLink, TransferEntry, TransferPerson, TransferPlan } from './plan.js';

/**
 * Account transfer steps. Each takes ports (the Identity API, a link writer, a reader), is DRY RUN unless `apply`, and
 * returns counts only: never an address, never a uid in a message. The CLI prints the result as is.
 */
export interface StepOptions { apply: boolean; only?: string | undefined; now: Date }
type Counts = Record<string, number>;
const bump = (c: Counts, k: string, by = 1): void => { c[k] = (c[k] ?? 0) + by; };
const picked = (plan: TransferPlan, only?: string): TransferEntry[] => (only ? plan.entries.filter((e) => e.userId === only) : plan.entries);

/** Provision: create the Identity users the plan asks for, no password, uid = the MTB3A user id. */
export async function runImport(plan: TransferPlan, api: IdentityApi, manifest: TransferManifest, o: StepOptions): Promise<{ mode: 'dry-run' | 'apply'; wouldCreate: number; created: number; skipped: Counts; failed: Counts }> {
  const skipped: Counts = {};
  const failed: Counts = {};
  const wanted = picked(plan, o.only).filter((e) => e.provision);
  // Identity may have changed since the plan was made (the Malafat import): never create over an address that exists now.
  const now = await api.byEmails(wanted.map((e) => e.email));
  const todo = wanted.filter((e) => {
    if (now.has(e.email)) { bump(skipped, 'ADDRESS_EXISTS_NOW'); return false; }
    return true;
  });
  if (!o.apply) return { mode: 'dry-run', wouldCreate: todo.length, created: 0, skipped, failed };
  const res = await api.create(todo.map((e) => ({ uid: e.uid as string, email: e.email, emailVerified: e.state === 'IMPORTABLE_VERIFIED', displayName: e.displayName })));
  const byUid = new Map(todo.map((e) => [e.uid as string, e]));
  for (const uid of res.created) manifest.created.push({ userId: (byUid.get(uid) as TransferEntry).userId, uid });
  for (const f of res.failed) bump(failed, f.code);
  return { mode: 'apply', wouldCreate: todo.length, created: res.created.length, skipped, failed };
}

export interface LinkWriter {
  /** One transaction: the row (proof OPERATOR) and its audit line. `conflict` = the uid or the person is linked elsewhere. */
  write(i: { userId: string; uid: string; auditOrgId: string | null; at: Date }): Promise<'linked' | 'exists' | 'conflict'>;
  /** Removes the OPERATOR-proof row for exactly this pair, with an audit line. false = there was none. */
  remove(i: { userId: string; uid: string; auditOrgId: string | null; at: Date }): Promise<boolean>;
}

/** Pre-link: only where the Identity user exists with the same address, verified, and MTB3A verified it too. */
export async function runLink(plan: TransferPlan, api: IdentityApi, writer: LinkWriter, manifest: TransferManifest, o: StepOptions): Promise<{ mode: 'dry-run' | 'apply'; ready: number; linked: number; alreadyLinked: number; skipped: Counts }> {
  const skipped: Counts = {};
  const wanted = picked(plan, o.only).filter((e) => e.preLink && e.uid);
  const found = await api.byUids(wanted.map((e) => e.uid as string));
  const ready: TransferEntry[] = [];
  for (const e of wanted) {
    const u = found.get(e.uid as string);
    if (!u) bump(skipped, 'IDENTITY_USER_MISSING');
    else if (u.email !== e.email) bump(skipped, 'ADDRESS_DIFFERS');
    else if (!u.emailVerified) bump(skipped, 'IDENTITY_NOT_VERIFIED');
    else ready.push(e);
  }
  if (!o.apply) return { mode: 'dry-run', ready: ready.length, linked: 0, alreadyLinked: 0, skipped };
  let linked = 0, already = 0;
  for (const e of ready) {
    const r = await writer.write({ userId: e.userId, uid: e.uid as string, auditOrgId: e.auditOrgId, at: o.now });
    if (r === 'linked') { linked += 1; manifest.linked.push({ userId: e.userId, uid: e.uid as string }); }
    else if (r === 'exists') already += 1;
    else bump(skipped, 'LINK_CONFLICT');
  }
  return { mode: 'apply', ready: ready.length, linked, alreadyLinked: already, skipped };
}

/** The window of an R3 check, and the sign-in methods that count as legacy (MTB3A's own). */
export const LEGACY_METHODS = ['password', 'passkey', 'email-code'] as const;

export const VERIFY_QUERIES = (days: number) => {
  if (!Number.isInteger(days) || days < 1 || days > 365) throw new Error('verify: --gate-days must be a whole number from 1 to 365');
  return {
    legacy: `SELECT a."entityId" AS "userId", count(*) AS "events" FROM "audit_events" a WHERE a."action" = 'user.signed_in'
      AND a."metadata"->>'method' IN (${LEGACY_METHODS.map((m) => `'${m}'`).join(', ')}) AND a."createdAt" > now() - interval '${days} days' AND a."entityId" IS NOT NULL GROUP BY a."entityId"`,
    identity: `SELECT DISTINCT a."entityId" AS "userId" FROM "audit_events" a WHERE a."action" = 'user.signed_in' AND a."metadata"->>'method' = 'identity' AND a."entityId" IS NOT NULL`,
  } as const;
};

export interface VerifyInput {
  people: readonly TransferPerson[];
  links: readonly IdentityLink[];
  ownerIds: ReadonlySet<string>;
  /** user id -> number of legacy sign-in events inside the window. */
  legacy: ReadonlyMap<string, number>;
  identitySignedIn: ReadonlySet<string>;
  allowed: ReadonlySet<string>;
  gateDays: number;
}

export interface VerifyReport {
  gateDays: number;
  active: number;
  linked: number;
  identityUserOk: number;
  unlinkedActive: number;
  identityMissing: number;
  addressMismatch: number;
  identityNotVerified: number;
  owners: number;
  ownersUnlinked: number;
  ownersNeverSignedInViaIdentity: number;
  usersWithLegacySignIn: number;
  legacySignInEvents: number;
  everSignedInViaIdentity: number;
  gate: { pass: boolean; failing: string[] };
  /** Opaque ids only, for the operator's own file, never printed. */
  who: { unlinked: string[]; ownersWaiting: string[]; legacyActive: string[] };
}

export async function buildVerifyReport(api: Pick<IdentityApi, 'byUids'>, i: VerifyInput): Promise<VerifyReport> {
  const active = i.people.filter((p) => p.status === 'ACTIVE');
  const linkOf = new Map(i.links.map((l) => [l.userId, l.uid]));
  const idUsers = await api.byUids([...new Set(active.map((p) => linkOf.get(p.userId)).filter((u): u is string => !!u))]);
  let ok = 0, missing = 0, mismatch = 0, unverified = 0;
  for (const p of active) {
    const uid = linkOf.get(p.userId);
    if (!uid) continue;
    const u = idUsers.get(uid);
    if (!u) missing += 1;
    else if (u.email !== p.email) mismatch += 1;
    else if (!u.emailVerified) unverified += 1;
    else ok += 1;
  }
  const unlinked = active.filter((p) => !linkOf.has(p.userId));
  const owners = active.filter((p) => i.ownerIds.has(p.userId));
  const ownersUnlinked = owners.filter((p) => !linkOf.has(p.userId));
  const ownersWaiting = owners.filter((p) => !i.identitySignedIn.has(p.userId));
  const legacyUsers = [...i.legacy].filter(([id, n]) => n > 0 && !i.allowed.has(id));
  const failing: string[] = [];
  if (unlinked.length) failing.push('ACTIVE_UNLINKED');
  if (missing || mismatch || unverified) failing.push('IDENTITY_USER_MISMATCH');
  if (ownersWaiting.length) failing.push('OWNER_NOT_SEEN_VIA_IDENTITY');
  if (legacyUsers.length) failing.push('LEGACY_SIGN_IN_IN_WINDOW');
  return {
    gateDays: i.gateDays, active: active.length, linked: active.length - unlinked.length, identityUserOk: ok, unlinkedActive: unlinked.length,
    identityMissing: missing, addressMismatch: mismatch, identityNotVerified: unverified, owners: owners.length, ownersUnlinked: ownersUnlinked.length,
    ownersNeverSignedInViaIdentity: ownersWaiting.length, usersWithLegacySignIn: legacyUsers.length, legacySignInEvents: legacyUsers.reduce((n, [, c]) => n + c, 0),
    everSignedInViaIdentity: active.filter((p) => i.identitySignedIn.has(p.userId)).length,
    gate: { pass: failing.length === 0, failing },
    who: { unlinked: unlinked.map((p) => p.userId), ownersWaiting: ownersWaiting.map((p) => p.userId), legacyActive: legacyUsers.map(([id]) => id) },
  };
}

export async function readVerifyInputs(inner: Reader, days: number): Promise<{ legacy: Map<string, number>; identitySignedIn: Set<string> }> {
  const db = guarded(inner);
  const q = VERIFY_QUERIES(days);
  const [legacy, identity] = await Promise.all([db.rows(q.legacy), db.rows(q.identity)]);
  return { legacy: new Map(legacy.map((r) => [str(r.userId), num(r.events)])), identitySignedIn: new Set(identity.map((r) => str(r.userId))) };
}

export interface RollbackOptions extends StepOptions { links: boolean; identity: boolean; includeSignedIn: boolean }

/** Rollback acts on the manifest only. Identity users that signed in are real accounts: kept unless `includeSignedIn`. */
export async function runRollback(plan: TransferPlan, api: IdentityApi, writer: LinkWriter, manifest: TransferManifest, o: RollbackOptions): Promise<{ mode: 'dry-run' | 'apply'; linksToRemove: number; linksRemoved: number; identityToDelete: number; identityDeleted: number; keptBecauseSignedIn: number; keptBecauseLinked: number; failed: Counts }> {
  const failed: Counts = {};
  const onlyOk = (userId: string): boolean => !o.only || o.only === userId;
  const audit = new Map(plan.entries.map((e) => [e.userId, e.auditOrgId]));
  const links = o.links ? manifest.linked.filter((l) => onlyOk(l.userId)) : [];
  let linksRemoved = 0;
  if (o.apply) for (const l of links) {
    if (await writer.remove({ userId: l.userId, uid: l.uid, auditOrgId: audit.get(l.userId) ?? null, at: o.now })) linksRemoved += 1;
  }
  const created = o.identity ? manifest.created.filter((c) => onlyOk(c.userId)) : [];
  const found = created.length ? await api.byUids(created.map((c) => c.uid)) : new Map();
  // A user still linked is not deleted (MTB3A would point at a uid that is gone): run with --links as well.
  const stillLinked = new Set(o.links ? [] : manifest.linked.map((l) => l.uid));
  const signedIn = (uid: string): boolean => !o.includeSignedIn && found.get(uid)?.lastLoginAt != null;
  const deletable = created.filter((c) => !signedIn(c.uid) && !stillLinked.has(c.uid)).map((c) => c.uid);
  const kept = created.filter((c) => signedIn(c.uid)).length;
  const keptLinked = created.filter((c) => !signedIn(c.uid) && stillLinked.has(c.uid)).length;
  let deleted = 0;
  if (o.apply && deletable.length) {
    // An Identity user must lose its link first, or MTB3A would point at a uid that is gone (the link step above).
    const r = await api.remove(deletable);
    deleted = r.removed.length;
    for (const f of r.failed) bump(failed, f.code);
  }
  return { mode: o.apply ? 'apply' : 'dry-run', linksToRemove: links.length, linksRemoved, identityToDelete: deletable.length, identityDeleted: deleted, keptBecauseSignedIn: kept, keptBecauseLinked: keptLinked, failed };
}
