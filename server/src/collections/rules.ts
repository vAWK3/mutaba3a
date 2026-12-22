import type { IsoDate } from '../dates.js';
import type { Weekday } from '../reminders/prefs.js';
import type { CollectionStageRule } from './records.js';

/**
 * MUT-2322 (epic MUT-2321, plan T2): what a jurisdiction pack says about chasing a late customer. Every figure is data
 * here, dated where the law dates it; no legal value lives in logic. A pack without `collections` offers none of it.
 */
export interface QuietHoursRule {
  /** Every day from this minute of local time... */
  readonly nightFromMinutes: number;
  /** ...until this one the next morning. */
  readonly nightToMinutes: number;
  /** Rest days: quiet from `fromMinutes` to `toMinutes` (1440 = the end of the day) on that weekday. */
  readonly restDays: readonly { readonly weekday: Weekday; readonly fromMinutes: number; readonly toMinutes: number }[];
}

export interface CollectionsRules {
  /** The default stages, in order: offset days after the anchor, and the pay-by days the message names. */
  readonly stages: readonly CollectionStageRule[];
  /** No step is due sooner than this many days after the previous one was sent. */
  readonly minDaysBetweenSteps: number;
  /** The most steps Home shows on one day. */
  readonly homeDailyCap: number;
  /** When a draft says "quiet now" (the client asks before handing it off). */
  readonly quietHours: QuietHoursRule;
  /**
   * MUT-2326: who reviewed these rules and the wording for this country, and when. `on` null = not reviewed: production
   * refuses to start with COLLECTIONS on (config.ts), dev, test and QA may turn it on.
   */
  readonly reviewed: { readonly by: string | null; readonly on: IsoDate | null };
}
