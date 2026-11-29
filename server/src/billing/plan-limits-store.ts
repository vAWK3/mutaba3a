import type { LedgerStore } from '../repositories/ports.js';
import { highWaterOf, limitsAt, scheduledAfter, type LimitsTable, type ScheduledChange } from './plan-limits.js';

type LimitsStore = Pick<LedgerStore, 'planLimits'>;

/** For callers whose store type may lack the rows (a narrow double): the code values stand in. */
export type MaybeLimitsStore = Partial<LimitsStore>;

/** MUT-950: every plan's limits in force at `now`, from the stored changes (cached by the store), else the code values. */
export async function limitsOf(store: LimitsStore, now: Date): Promise<LimitsTable> {
  return limitsAt(await store.planLimits.rows(), now);
}

/** MUT-950: the highest value each limit ever had in force: what the business lock enforces, so a decrease never locks anyone. */
export async function highWaterLimitsOf(store: MaybeLimitsStore, now: Date): Promise<LimitsTable> {
  return highWaterOf((await store.planLimits?.rows()) ?? [], now);
}

/** MUT-950: the limits in force and the changes announced but not yet in force (GET /v1/plans, the notices). */
export async function limitsViewOf(store: LimitsStore, now: Date): Promise<{ limits: LimitsTable; scheduled: ScheduledChange[] }> {
  const rows = await store.planLimits.rows();
  return { limits: limitsAt(rows, now), scheduled: scheduledAfter(rows, now) };
}
