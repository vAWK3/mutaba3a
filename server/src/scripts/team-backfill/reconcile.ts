import { TeamClientError, type BusinessNames, type SeedMember, type SentDetails, type TeamClient, type TeamSource } from '../../identity/team-client.js';
import type { BusinessTeamRecord, BusinessTeamRepository } from '../../repositories/ports.js';
import { teamName, type TeamPlan } from './plan.js';

/**
 * BAR-46 (ADR-711 d3): the MIRROR. MTB3A's memberships are the truth while a business is MIRROR; this brings the Team
 * service's copy to them. It is a reconciler, not a hook on each write: memberships change in many places (sign-up,
 * invitation accept, role change, removal, the Malafat seat sync, account purge) and one idempotent diff cannot miss
 * one of them. The same diff is the drift check before a business flips to TEAM: zero operations = no drift.
 *
 * WHOSE ROW IS IT. One team holds the people of every app, and the Team service does not say which app put a row there
 * (a firm's Malafat-only staff are seeded with the same call and the same key). So a row MTB3A does not want is marked
 * REMOVED only when it is known to be MTB3A's own:
 *
 *   1. MTB3A recorded putting it there (`business_teams.mirroredMemberIds`). Covers a linked person (uid), a person who
 *      linked or unlinked since, and a purged account, whose user row and link are gone; or
 *   2. its id starts with `invite:`, which only MTB3A writes; or
 *   3. its id is an existing MTB3A user id. Every app writes its own ids, so only MTB3A writes these.
 *
 * THE OWNER FOLLOWS (Team 0.16.0, BAR-241). The team's owner is changed first, then the team is read again and diffed as
 * usual in the same run, which removes the old id or gives a former owner their role. It happens when the business is
 * handed over (MUT-834, a closed account) and when the same owner links their Barmajiyat account (`linked`), which turns
 * their id from the MTB3A user id into the uid. The old owner's id is MTB3A's own row: only MTB3A sets a MIRROR team's owner.
 *
 * Left untouched, removals included, and reported in `ownerStuck`:
 *   - the call is refused: the owner changed meanwhile (409, the next run reads it again), or the Team service is still
 *     0.15.0 and has no such call (404 NOT_FOUND);
 *   - the team's owner is an id no MTB3A person has now (`TEAM_OWNER_UNKNOWN`). A password reset removes the owner's
 *     connection until they connect again (ADR-782): following it would take their uid out of the team every app reads.
 *
 * THE NAME FOLLOWS TOO (MUT-2722), when the plan carries one: for a MIRROR and a TEAM business alike, since MTB3A owns a
 * business's details. Never when the team is missing (the seed carries it), when its owner is another id, or when the service is
 * older than 0.21.0 and does not say which name it has: it would be sent on every run. A name that is refused holds nothing else
 * back, and names are not drift.
 *
 * NAMES BY LANGUAGE AND THE LOGO (MUT-2862), when the snapshot carries them: compared with what MTB3A itself last sent
 * (the state's `details`), so an unchanged business sends nothing and the logo's file is read only when its SHA-256 differs.
 * A business with nothing left in the snapshot is still compared: a cleared name and a removed logo are sent too. Two
 * passes: every business's member changes are sent first, then names and logos for all, so a hanging details or logo route
 * delays nobody's membership. A seeded business gets them in the same run. A logo the service refuses is not sent again by
 * this process until it changes. Neither is drift.
 *
 * Every other row is left as it is. It is reported `unsure` when it could have been MTB3A's: the uid of a linked MTB3A
 * person with no record, or an id shaped like an MTB3A user id that no account has (a purge, or another app's id). The
 * rest are `kept`: people who are not MTB3A users.
 */
export type MirrorOp =
  | { op: 'seed'; orgId: string; ownerId: string; name?: string; members: SeedMember[] }
  | { op: 'mirror'; orgId: string; id: string; role: SeedMember['role']; status: SeedMember['status'] }
  | { op: 'owner'; orgId: string; ownerId: string; expectedOwnerId: string };

export interface TeamState { ownerId: string; source: TeamSource; name?: string | null; members: SeedMember[]; details?: SentDetails }

/** What MTB3A holds of a business's names by language and current logo (the file itself is read only to send it). */
export interface BrandSnapshot { names: BusinessNames; logo?: { id: string; sha256: string } }

export interface DetailsSource {
  brands: ReadonlyMap<string, BrandSnapshot>;
  logo: (orgId: string, logoId: string) => Promise<{ bytes: Uint8Array; contentType: string } | null>;
  /** `${orgId}:${sha256}` of each refused file; the caller keeps it between runs. */
  refused: Set<string>;
  log: (line: { event: string; businessId: string; code: string }) => void;
}

const REFUSED_LOGO: ReadonlySet<string> = new Set(['LOGO_TYPE', 'LOGO_TOO_LARGE']);
const LANGUAGES = ['ar', 'en', 'he'] as const;

/** As the service takes them: trimmed, at most 200 characters, and no empty one. */
const namesAsSent = (names: BusinessNames): BusinessNames =>
  Object.fromEntries(LANGUAGES.flatMap((l) => { const name = teamName(names[l]); return name ? [[l, name]] : []; }));

/** What MTB3A knows about the ids in a team. */
export interface KnownIds {
  /** The rows MTB3A recorded putting in this business's team. */
  mirrored: ReadonlySet<string>;
  /** Every MTB3A user id. */
  userIds: ReadonlySet<string>;
  /** Every Identity uid linked to an MTB3A person. */
  linkedUids: ReadonlySet<string>;
}

/** What every business's diff shares, and where the records are kept (null: read only, as in a dry run). */
export interface ReconcileKnowledge {
  teams: ReadonlyMap<string, Pick<BusinessTeamRecord, 'source' | 'mirroredMemberIds'>>;
  userIds: ReadonlySet<string>;
  linkedUids: ReadonlySet<string>;
}

export type ReconcilePlan =
  | { kind: 'ops'; ops: MirrorOp[]; kept: string[]; unsure: string[] }
  | { kind: 'skip'; reason: 'NOT_MIRROR' | 'OWNER_CHANGED' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RowOwner = 'mtb3a' | 'unsure' | 'other';
/** The rule above, for a row MTB3A does not want. */
export function rowOwner(id: string, known: KnownIds): RowOwner {
  if (known.mirrored.has(id) || id.startsWith('invite:') || known.userIds.has(id)) return 'mtb3a';
  return known.linkedUids.has(id) || UUID.test(id) ? 'unsure' : 'other';
}

/** What to send so the copy matches `desired`. `actual` null = no team yet. */
export function planReconcile(desired: TeamPlan, actual: TeamState | null, known: KnownIds): ReconcilePlan {
  if (!actual) return { kind: 'ops', ops: [{ op: 'seed', orgId: desired.orgId, ownerId: desired.ownerId, ...(desired.name ? { name: desired.name } : {}), members: desired.members }], kept: [], unsure: [] };
  if (actual.source !== 'MIRROR') return { kind: 'skip', reason: 'NOT_MIRROR' };
  if (actual.ownerId !== desired.ownerId) return { kind: 'skip', reason: 'OWNER_CHANGED' };
  const have = new Map(actual.members.map((m) => [m.id, m]));
  const want = new Set(desired.members.map((m) => m.id));
  const ops: Array<Extract<MirrorOp, { op: 'mirror' }>> = [];
  const kept: string[] = [];
  const unsure: string[] = [];
  for (const m of desired.members) {
    const h = have.get(m.id);
    if (!h || h.role !== m.role || h.status !== m.status) ops.push({ op: 'mirror', orgId: desired.orgId, id: m.id, role: m.role, status: m.status });
  }
  for (const h of actual.members) {
    if (want.has(h.id) || h.status === 'REMOVED' || h.id === desired.ownerId) continue;
    const owner = rowOwner(h.id, known);
    // Gone from MTB3A (removed, accepted into another id, invitation expired): the copy says REMOVED, never deletes.
    if (owner === 'mtb3a') ops.push({ op: 'mirror', orgId: desired.orgId, id: h.id, role: h.role, status: 'REMOVED' });
    else (owner === 'unsure' ? unsure : kept).push(h.id);
  }
  return { kind: 'ops', ops: ops.sort((a, b) => a.id.localeCompare(b.id)), kept: kept.sort(), unsure: unsure.sort() };
}

/** `linked`: the same person, whose id became their Barmajiyat uid. */
export interface OwnerMove { orgId: string; teamOwnerId: string; ownerId: string; linked: boolean }

export interface ReconcileReport {
  businesses: number;
  inSync: number;
  seeded: number;
  changed: number;
  skipped: Array<{ orgId: string; reason: string }>;
  operations: number;
  /** Businesses whose owner was changed in the team (dry run: would be). Opaque ids only. */
  ownerMoved: OwnerMove[];
  /** Businesses not copied because the team's owner is another id and could not be changed, and why. */
  ownerStuck: Array<OwnerMove & { because: string }>;
  /** Businesses whose name was sent (dry run: would be). Ids only, never the name. */
  renamed: string[];
  /** Businesses whose name could not be sent, and why. */
  nameStuck: Array<{ orgId: string; because: string }>;
  /** Businesses whose names by language or logo were sent (dry run: would be). Ids only. */
  detailed: string[];
  /** Businesses whose names or logo could not be sent, and why. */
  detailStuck: Array<{ orgId: string; because: string }>;
  /** Rows of people who are not MTB3A users, left alone. */
  kept: Array<{ orgId: string; ids: string[] }>;
  /** Rows that could have been MTB3A's, left alone: for a person to look at. */
  unsure: Array<{ orgId: string; ids: string[] }>;
}

export interface ReconcileOptions {
  dryRun: boolean;
  known: ReconcileKnowledge;
  /** Where MTB3A records what it mirrored. Required to apply: without a record, a later removal can't be told apart. */
  records: { teams: Pick<BusinessTeamRepository, 'record'>; now: () => Date };
  /** BAR-78: sees each business's diff before it is applied (the job dates the oldest unmirrored change from it). */
  onOps?: (orgId: string, ops: readonly MirrorOp[], actual: TeamState | null) => void;
  /** MUT-2862: absent while TEAM_BRAND is off. */
  details?: DetailsSource;
}

/** The team as `changeOwner` leaves it, for a dry run. */
const withOwner = (team: TeamState, ownerId: string): TeamState => ({ ...team, ownerId, members: [...team.members.filter((m) => m.id !== ownerId), { id: ownerId, role: 'ADMIN', status: 'ACTIVE' }] });

/** Refused with nothing done: the owner is not the one just read, or the service has no such call (before 0.16.0). */
const ownerRefused = (e: unknown): e is TeamClientError =>
  e instanceof TeamClientError && ((e.status === 409 && e.code === 'OWNER_MISMATCH') || (e.status === 404 && e.code === 'NOT_FOUND'));

const sameIds = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((id) => b.has(id));

/** Reads each business's copy, diffs, and (unless `dryRun`) applies. Never throws on one business: it is reported. */
export async function reconcileAll(client: Pick<TeamClient, 'state' | 'seed' | 'mirrorMember' | 'changeOwner' | 'rename' | 'setNames' | 'setLogo' | 'removeLogo'>, plans: readonly TeamPlan[], options: ReconcileOptions): Promise<ReconcileReport> {
  const { dryRun, known, records, onOps, details } = options;
  const report: ReconcileReport = { businesses: plans.length, inSync: 0, seeded: 0, changed: 0, skipped: [], operations: 0, ownerMoved: [], ownerStuck: [], renamed: [], nameStuck: [], detailed: [], detailStuck: [], kept: [], unsure: [] };

  /** `sent`: what the service holds from MTB3A. Never throws. */
  const sendDetails = async (orgId: string, sent: SentDetails | undefined): Promise<void> => {
    if (!details) return;
    const brand = details.brands.get(orgId) ?? { names: {} };
    const names = namesAsSent(brand.names);
    const namesDiffer = LANGUAGES.some((l) => names[l] !== sent?.names?.[l]);
    const logo = brand.logo && brand.logo.sha256 !== sent?.logo?.ref ? brand.logo : null;
    const key = logo ? `${orgId}:${logo.sha256}` : '';
    const refused = logo !== null && details.refused.has(key);
    const removed = !brand.logo && Boolean(sent?.logo);
    if (refused) report.detailStuck.push({ orgId, because: 'LOGO_REFUSED' });
    if (!namesDiffer && !removed && (!logo || refused)) return;
    try {
      if (!dryRun) {
        if (namesDiffer) await client.setNames(orgId, names);
        if (logo && !refused) {
          const file = await details.logo(orgId, logo.id);
          if (file) await client.setLogo(orgId, file.bytes, file.contentType);
        }
        if (removed) await client.removeLogo(orgId);
      }
      report.detailed.push(orgId);
    } catch (e) {
      const because = e instanceof TeamClientError ? e.code : 'NO_ANSWER';
      if (logo && REFUSED_LOGO.has(because)) {
        details.refused.add(key);
        details.log({ event: 'team_logo_refused', businessId: orgId, code: because });
      }
      report.detailStuck.push({ orgId, because });
    }
  };

  /** The businesses in the team, whose names and logo the second pass sends. */
  const detailsDue: Array<{ orgId: string; sent: SentDetails | undefined }> = [];

  for (const desired of plans) {
    const { orgId } = desired;
    const before = known.teams.get(orgId);
    let last = before ? { source: before.source, ids: new Set(before.mirroredMemberIds) } : null;
    /** Written only when it differs, so a quiet run writes nothing. */
    const record = async (source: TeamSource, ids: ReadonlySet<string>): Promise<void> => {
      if (dryRun || (last && last.source === source && sameIds(last.ids, ids))) return;
      await records.teams.record({ organizationId: orgId, source, mirroredMemberIds: [...ids].sort(), at: records.now() });
      last = { source, ids: new Set(ids) };
    };
    /** Set once the business is in the team; `sent` is what the service holds from MTB3A. */
    let inTeam: { sent: SentDetails | undefined } | null = null;
    try {
      let actual: TeamState | null = await client.state(orgId);
      const mirrored = new Set(before?.mirroredMemberIds);
      const wanted = new Set(desired.members.map((m) => m.id));
      // A business MTB3A knows as TEAM whose team is not there: never seeded over, that would hand it back to MTB3A.
      if (!actual && before?.source === 'TEAM') { report.skipped.push({ orgId, reason: 'TEAM_MISSING' }); continue; }
      const move = actual?.source === 'MIRROR' && actual.ownerId !== desired.ownerId
        ? { orgId, teamOwnerId: actual.ownerId, ownerId: desired.ownerId, linked: actual.ownerId === desired.ownerUserId } : null;
      if (actual && move) {
        const stuck = (because: string) => {
          report.skipped.push({ orgId, reason: 'OWNER_CHANGED' });
          report.ownerStuck.push({ ...move, because });
        };
        if (!known.userIds.has(move.teamOwnerId) && !known.linkedUids.has(move.teamOwnerId)) {
          stuck('TEAM_OWNER_UNKNOWN');
          await record('MIRROR', mirrored);
          continue;
        }
        if (dryRun) actual = withOwner(actual, move.ownerId);
        else {
          // Recorded first, as below: a run that stops after the call still knows both ids are MTB3A's.
          await record('MIRROR', new Set([...mirrored, move.teamOwnerId, move.ownerId]));
          try {
            await client.changeOwner(orgId, move.ownerId, move.teamOwnerId);
          } catch (e) {
            // Moved to TEAM meanwhile: nothing is stuck, the next run records it.
            if (e instanceof TeamClientError && e.code === 'NOT_MIRRORED') throw e;
            if (!ownerRefused(e)) {
              report.ownerStuck.push({ ...move, because: e instanceof Error ? e.message : 'ERROR' });
              throw e;
            }
            stuck(e.code);
            await record('MIRROR', mirrored);
            continue;
          }
          actual = await client.state(orgId);
        }
        mirrored.add(move.teamOwnerId).add(move.ownerId);
        report.ownerMoved.push(move);
        report.operations += 1;
        report.changed += 1;
        onOps?.(orgId, [{ op: 'owner', orgId, ownerId: move.ownerId, expectedOwnerId: move.teamOwnerId }], actual);
        // Gone between the two reads: never seeded over.
        if (!actual) { report.skipped.push({ orgId, reason: 'TEAM_MISSING' }); continue; }
      }
      if (actual && desired.name && actual.name !== undefined && actual.name !== desired.name) {
        try {
          // A mirrored team's owner is moved first (above): while it differs, nothing is forced.
          if (actual.source === 'MIRROR' && actual.ownerId !== desired.ownerId) throw new TeamClientError(409, 'OWNER_MISMATCH');
          // MUT-2891: a TEAM business may have another owner there. MTB3A stays the name's keeper, so it is sent to that
          // owner's team, as the names by language and the logo are.
          if (!dryRun) await client.rename(orgId, actual.ownerId, desired.name);
          report.renamed.push(orgId);
        } catch (e) {
          report.nameStuck.push({ orgId, because: e instanceof TeamClientError ? e.code : 'NO_ANSWER' });
        }
      }
      if (actual) inTeam = { sent: actual.details };
      const diff = planReconcile(desired, actual, { mirrored, userIds: known.userIds, linkedUids: known.linkedUids });
      if (diff.kind === 'skip') {
        report.skipped.push({ orgId, reason: diff.reason });
        // An owner that could not be settled: nothing is sent about this business.
        if (diff.reason === 'OWNER_CHANGED') inTeam = null;
        // Changed again since this run's own change: the next run reads it again.
        if (actual && diff.reason === 'OWNER_CHANGED') report.ownerStuck.push({ orgId, teamOwnerId: actual.ownerId, ownerId: desired.ownerId, linked: actual.ownerId === desired.ownerUserId, because: 'OWNER_MISMATCH' });
        // The access path asks the Team service only about a business recorded TEAM.
        if (actual) await record(actual.source, mirrored);
        continue;
      }
      if (diff.kept.length > 0) report.kept.push({ orgId, ids: diff.kept });
      if (diff.unsure.length > 0) report.unsure.push({ orgId, ids: diff.unsure });
      if (diff.ops.length === 0) {
        if (!move) report.inSync += 1;
        await record('MIRROR', wanted);
        continue;
      }
      onOps?.(orgId, diff.ops, actual);
      report.operations += diff.ops.length;
      if (diff.ops[0]!.op === 'seed') report.seeded += 1; else if (!move) report.changed += 1;
      if (dryRun) {
        if (!actual) inTeam = { sent: undefined };
        continue;
      }
      // Recorded before it is sent, so a run that stops half way still knows its own rows; narrowed once all of it landed,
      // so a person MTB3A let go who another app then adds is that app's.
      await record('MIRROR', new Set([...mirrored, ...wanted]));
      for (const o of diff.ops) {
        if (o.op === 'seed') await client.seed(o.orgId, o.ownerId, o.members, ...(o.name ? [o.name] : []));
        else if (o.op === 'mirror') await client.mirrorMember(o.orgId, o.id, o.role, o.status);
      }
      await record('MIRROR', wanted);
      if (diff.ops[0]!.op === 'seed') inTeam = { sent: undefined };
    } catch (e) {
      report.skipped.push({ orgId, reason: e instanceof Error ? e.message : 'ERROR' });
    } finally {
      // However the business's turn ended.
      if (inTeam) detailsDue.push({ orgId, sent: inTeam.sent });
    }
  }
  // After everyone's members; it never throws.
  for (const { orgId, sent } of detailsDue) await sendDetails(orgId, sent);
  return report;
}
