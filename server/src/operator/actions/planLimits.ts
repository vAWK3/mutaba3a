import { randomUUID } from 'node:crypto';
import type { Logger } from '../../logger.js';
import { limitsAt, planLimitChange, PlanLimitsInvalid, scheduledAfter, type LimitsTable, type PlanLimitRow, type ScheduledChange } from '../../billing/plan-limits.js';
import { ApiError } from '../../errors.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { byLabelOf, type ActionContext } from '../actor.js';

/**
 * MUT-950 (epic MUT-949): the operator's one lever on the plan limits. Shared by the admin token and (MUT-951) the
 * portal's operator console, like the other actions in this folder. Runs on the unguarded base store: `apply` is an
 * `operator` method of the store guard. The change rows are the audit trail (a plan change belongs to no profile, so
 * the per-profile audit log cannot hold it), and each change is also one structured log line.
 */
export interface PlanLimitActionOptions {
  store: Pick<LedgerStore, 'planLimits'>;
  logger: Logger;
}

export interface PlanLimitsView {
  /** In force at the request's time. */
  limits: LimitsTable;
  /** Announced, not in force yet. */
  scheduled: ScheduledChange[];
  /** Every row ever written, oldest first, cancelled ones marked. */
  history: PlanLimitRow[];
}

export interface PlanLimitsApplied {
  /** The rows written; empty when the proposal changed nothing. */
  changes: PlanLimitRow[];
  /** How many pending rows the proposal replaced. */
  cancelled: number;
}

export function planLimitActions(options: PlanLimitActionOptions) {
  const { store, logger } = options;

  /** The limits in force, what is announced, and the whole history (a fresh read, never the cache). */
  async function view(at: Date): Promise<PlanLimitsView> {
    const history = await store.planLimits.rows({ fresh: true });
    return { limits: limitsAt(history, at), scheduled: scheduledAfter(history, at), history };
  }

  /**
   * Moves the plans to `proposed`, the full table the operator wants to end up with. A value above the one in force takes
   * effect now, below it on the first of next month (billing/plan-limits.ts). 422 VALIDATION_FAILED, naming each plan and
   * field, for a table that breaks the rules now or when a scheduled change lands.
   */
  async function apply(ctx: ActionContext, proposed: LimitsTable): Promise<PlanLimitsApplied> {
    const rows = await store.planLimits.rows({ fresh: true });
    let change;
    try {
      change = planLimitChange(rows, proposed, ctx.at);
    } catch (err) {
      if (err instanceof PlanLimitsInvalid) throw new ApiError('VALIDATION_FAILED', 'These plan limits break the rules', { problems: err.problems.map((p) => ({ plan: p.plan, field: p.field, reason: p.reason })) });
      throw err;
    }
    if (change.changes.length === 0 && change.cancel.length === 0) return { changes: [], cancelled: 0 };
    const batchId = randomUUID();
    const createdBy = byLabelOf(ctx.actor, 'admin');
    const written = await store.planLimits.apply({ changes: change.changes, cancel: change.cancel, createdBy, batchId, at: ctx.at });
    logger.info(
      { requestId: ctx.requestId, batchId, createdBy, changes: written.map((r) => ({ plan: r.plan, field: r.field, from: r.previousValue, to: r.value, effectiveFrom: r.effectiveFrom.toISOString() })), cancelled: change.cancel.length },
      'plan limits changed',
    );
    return { changes: written, cancelled: change.cancel.length };
  }

  return { view, apply };
}
