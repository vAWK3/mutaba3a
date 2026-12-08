import type { IsoDate } from '../dates.js';
import type { SupportWeeklyNumbers, Mailer } from '../email/ports.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { lastTwoWeeks, supportMetricsFor, type SupportMetrics } from './metrics.js';

/**
 * MUT-1246 (epic MUT-1238, ADR-478, plan D17): Monday's support numbers to every operator, in the operator's locale: last week
 * (Monday to Sunday, Jerusalem days) against the week before. Cloud Scheduler calls it Monday 08:00 Asia/Jerusalem. One mail per
 * operator and week: the key carries the week's first day, so a retry or a second run sends nothing twice. Counts only in the
 * result and the log.
 */
export interface SupportWeeklySummary {
  from: IsoDate;
  to: IsoDate;
  operators: number;
  sent: number;
}

const calendarDay = (day: IsoDate) => {
  const [year, month, d] = day.split('-').map(Number) as [number, number, number];
  return { year, month, day: d };
};

export function weeklyNumbersOf(m: SupportMetrics): SupportWeeklyNumbers {
  return {
    opened: m.opened.total,
    withinPromisePercent: m.firstReply.withinPromisePercent,
    p1MedianMinutes: m.p1MedianFirstReplyWorkingMinutes,
    threadsPerCustomer: m.threadsPerActiveCustomerPerMonth,
    costPerCustomerMinor: m.staff.costPerActiveCustomerMinor,
    outcomes: { product_fix: m.outcomes.product_fix, guide: m.outcomes.guide, answer: m.outcomes.answer },
  };
}

export async function runSupportWeekly(deps: { store: Pick<LedgerStore, 'support' | 'usage'>; mailer: Mailer; logger: Pick<Logger, 'info' | 'warn'>; now: Date }): Promise<SupportWeeklySummary> {
  const { store, mailer, now } = deps;
  const { timezone } = await store.support.settings();
  const weeks = lastTwoWeeks(now, timezone);
  const [last, before] = [await supportMetricsFor(store, weeks.last, now), await supportMetricsFor(store, weeks.before, now)];
  const operators = await store.support.operators();
  const vars = { from: calendarDay(weeks.last.from), to: calendarDay(weeks.last.to), last: weeklyNumbersOf(last), before: weeklyNumbersOf(before) };
  let sent = 0;
  for (const operator of operators) {
    try {
      const result = await mailer.send({ to: operator.email, template: 'support-weekly', locale: operator.locale, vars, idempotencyKey: `support-weekly:${weeks.last.from}:${operator.userId}` });
      if (result.status === 'sent') sent += 1;
    } catch (err) {
      deps.logger.warn({ err, event: 'support_weekly_failed' }, 'support weekly mail not sent');
    }
  }
  const summary: SupportWeeklySummary = { from: weeks.last.from, to: weeks.last.to, operators: operators.length, sent };
  deps.logger.info({ job: 'support-weekly', ...summary }, 'support weekly');
  return summary;
}
