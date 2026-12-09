import type { Logger } from '../logger.js';
import { dueStateOf } from './clock.js';
import type { SupportNotifier, SupportNotifyContext } from './notify.js';
import type { SupportNudgeStage, SupportRepository, SupportThreadRecord } from './records.js';
import { SUPPORT_RETENTION_FLOOR_MONTHS, type SupportSettingsRecord } from './settings.js';

/**
 * MUT-1374 (epic MUT-1238, ADR-476, plan D12): the desk's reply-clock sweep, every ten minutes by Cloud Scheduler.
 *
 *   - An open thread is nudged once when it enters due_soon (under a quarter of its promise left; `nudged_at`) and once
 *     when it goes late (`late_nudged_at`). A thread that is waiting on the person or closed is nobody's to answer.
 *     Reopening or a priority change clears both marks (service.ts), so the next cycle nudges again.
 *   - A thread already late that was never nudged due-soon gets the late nudge only: a late claim also marks `nudged_at`.
 *   - Threads whose last message is older than the retention setting (24 months by default) are purged, with their messages.
 *
 * The selection is pure (`now` is a parameter); the nudge is claimed in the store before it is sent, so two overlapping
 * runs never both send it. Counts only in the result and the log, never a name, an address or a text.
 */
export interface SupportSweepSummary {
  nudgedDueSoon: number;
  nudgedLate: number;
  purged: number;
}

export function nudgeStageOf(thread: SupportThreadRecord, now: Date, settings: SupportSettingsRecord): SupportNudgeStage | null {
  if (thread.status !== 'open') return null;
  const state = dueStateOf({ replyBy: thread.replyBy, priority: thread.priority, now }, settings);
  if (state === 'late') return thread.lateNudgedAt === null ? 'late' : null;
  if (state === 'due_soon') return thread.nudgedAt === null ? 'due_soon' : null;
  return null;
}

/** The instant before which a last message is past retention: `months` calendar months before `now` (UTC). */
export function retentionCutoff(now: Date, months: number): Date {
  const cutoff = new Date(now.getTime());
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  return cutoff;
}

export async function runSupportSweep(deps: { support: SupportRepository; notifier: SupportNotifier; logger: Pick<Logger, 'info'>; ctx: SupportNotifyContext }): Promise<SupportSweepSummary> {
  const { support, notifier, ctx } = deps;
  const settings = await support.settings();
  const summary: SupportSweepSummary = { nudgedDueSoon: 0, nudgedLate: 0, purged: 0 };
  for (const thread of await support.nudgeCandidates()) {
    const stage = nudgeStageOf(thread, ctx.now, settings);
    if (!stage || !(await support.claimNudge({ threadId: thread.id, stage, at: ctx.now }))) continue;
    await notifier.nudged(thread, stage, ctx);
    if (stage === 'late') summary.nudgedLate += 1;
    else summary.nudgedDueSoon += 1;
  }
  // M1: never sooner than the floor, whatever the row says.
  summary.purged = await support.purgeBefore(retentionCutoff(ctx.now, Math.max(settings.retentionMonths, SUPPORT_RETENTION_FLOOR_MONTHS)));
  deps.logger.info({ job: 'support-sweep', ...summary }, 'support sweep');
  return summary;
}
