import type { IsoDate } from '../dates.js';
import type { Weekday } from '../reminders/prefs.js';
import type { CaseEvidenceKind, CollectionLevel, CollectionStageRule } from './records.js';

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
  /** MUT-2338: the level a customer with none of their own is chased at. */
  readonly defaultLevel: CollectionLevel;
  /** The most steps Home shows on one day. */
  readonly homeDailyCap: number;
  /** When a draft says "quiet now" (the client asks before handing it off). */
  readonly quietHours: QuietHoursRule;
  /**
   * MUT-2326: who reviewed and approved these rules and the wording for this country, and when. `on` null = not approved: production
   * refuses to start with COLLECTIONS on (config.ts), dev, test and QA may turn it on.
   */
  readonly reviewed: { readonly by: string | null; readonly on: IsoDate | null };
  /** MUT-2323: when a collection file is ready and what its checklist reads. Absent: no collection file in this country. */
  readonly case?: CaseRules;
}

/** MUT-2323 (epic MUT-2321): the collection file's rules, all data, approved per country (MUT-2326). */
export interface CaseRules {
  readonly minDaysOverdue: number;
  /** Per currency, minor units; a currency left out has no minimum. */
  readonly minAmount: Readonly<Record<string, bigint>>;
  /** Contacts in the log (sends and logged calls, meetings, letters). */
  readonly minAttempts: number;
  /** The pre-legal notice counts only with proof of posting: a registered letter in the log or POSTAL_RECEIPT evidence. */
  readonly prelegalNeedsPostalReceipt: boolean;
  /** The small-claims ceiling by the day it starts (shown, never decided on). */
  readonly smallClaimsCeiling: readonly { readonly from: IsoDate; readonly currency: string; readonly minor: bigint }[];
  /** The evidence kinds offered, in order. */
  readonly evidenceKinds: readonly CaseEvidenceKind[];
  /** What counts as a signed agreement besides AGREEMENT evidence (Basel's inbox mut-2321-1222022621-4, recommended yes). */
  readonly agreementSources: { readonly feeAgreement: boolean; readonly acceptedQuote: boolean };
  /** The issued documents on an overdue Owed that prove the service (a tax invoice counts, inbox -4). */
  readonly serviceProofDocTypes: readonly string[];
}
