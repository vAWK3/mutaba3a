import type { SeedMember, TeamClient, TeamSource } from '../../identity/team-client.js';
import type { TeamPlan } from './plan.js';

/**
 * BAR-46 (ADR-711 d3): the MIRROR. MTB3A's memberships are the truth while a business is MIRROR; this brings the Team
 * service's copy to them. It is a reconciler, not a hook on each write: memberships change in many places (sign-up,
 * invitation accept, role change, removal, the Malafat seat sync, account purge) and one idempotent diff cannot miss
 * one of them. The same diff is the drift check before a business flips to TEAM: zero operations = no drift.
 */
export type MirrorOp =
  | { op: 'seed'; orgId: string; ownerId: string; members: SeedMember[] }
  | { op: 'mirror'; orgId: string; id: string; role: SeedMember['role']; status: SeedMember['status'] };

export interface TeamState { ownerId: string; source: TeamSource; members: SeedMember[] }

export type ReconcilePlan =
  | { kind: 'ops'; ops: MirrorOp[] }
  | { kind: 'skip'; reason: 'NOT_MIRROR' | 'OWNER_CHANGED' };

/** What to send so the copy matches `desired`. `actual` null = no team yet. */
export function planReconcile(desired: TeamPlan, actual: TeamState | null): ReconcilePlan {
  if (!actual) return { kind: 'ops', ops: [{ op: 'seed', orgId: desired.orgId, ownerId: desired.ownerId, members: desired.members }] };
  if (actual.source !== 'MIRROR') return { kind: 'skip', reason: 'NOT_MIRROR' };
  if (actual.ownerId !== desired.ownerId) return { kind: 'skip', reason: 'OWNER_CHANGED' };
  const have = new Map(actual.members.map((m) => [m.id, m]));
  const want = new Map(desired.members.map((m) => [m.id, m]));
  const ops: MirrorOp[] = [];
  for (const m of desired.members) {
    const h = have.get(m.id);
    if (!h || h.role !== m.role || h.status !== m.status) ops.push({ op: 'mirror', orgId: desired.orgId, id: m.id, role: m.role, status: m.status });
  }
  for (const h of actual.members) {
    // Gone from MTB3A (removed, accepted into another id, invitation expired): the copy says REMOVED, never deletes.
    if (!want.has(h.id) && h.status !== 'REMOVED' && h.id !== desired.ownerId) ops.push({ op: 'mirror', orgId: desired.orgId, id: h.id, role: h.role, status: 'REMOVED' });
  }
  return { kind: 'ops', ops: ops.sort((a, b) => (a.op === 'seed' ? '' : a.op === 'mirror' ? a.id : '').localeCompare(b.op === 'mirror' ? b.id : '')) };
}

export interface ReconcileReport { businesses: number; inSync: number; seeded: number; changed: number; skipped: Array<{ orgId: string; reason: string }>; operations: number }

/** Reads each business's copy, diffs, and (unless `dryRun`) applies. Never throws on one business: it is reported. */
export async function reconcileAll(
  client: Pick<TeamClient, 'state' | 'seed' | 'mirrorMember'>,
  plans: readonly TeamPlan[],
  dryRun: boolean,
  /** BAR-78: sees each business's diff before it is applied (the job dates the oldest unmirrored change from it). */
  onOps?: (orgId: string, ops: readonly MirrorOp[], actual: TeamState | null) => void,
): Promise<ReconcileReport> {
  const report: ReconcileReport = { businesses: plans.length, inSync: 0, seeded: 0, changed: 0, skipped: [], operations: 0 };
  for (const desired of plans) {
    try {
      const actual = await client.state(desired.orgId);
      const diff = planReconcile(desired, actual);
      if (diff.kind === 'skip') { report.skipped.push({ orgId: desired.orgId, reason: diff.reason }); continue; }
      if (diff.ops.length === 0) { report.inSync += 1; continue; }
      onOps?.(desired.orgId, diff.ops, actual);
      report.operations += diff.ops.length;
      if (diff.ops[0]!.op === 'seed') report.seeded += 1; else report.changed += 1;
      if (dryRun) continue;
      for (const o of diff.ops) {
        if (o.op === 'seed') await client.seed(o.orgId, o.ownerId, o.members);
        else await client.mirrorMember(o.orgId, o.id, o.role, o.status);
      }
    } catch (e) {
      report.skipped.push({ orgId: desired.orgId, reason: e instanceof Error ? e.message : 'ERROR' });
    }
  }
  return report;
}
