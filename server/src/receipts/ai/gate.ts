import { limitsOf } from '../../billing/plan-limits-store.js';
import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { hardCapOf, weekCapOf } from '../../usage/caps.js';
import type { UsagePlan } from '../../usage/kinds.js';
import { usageMonthOf } from '../../usage/month.js';
import { usageWeekOf } from '../../usage/week.js';
import { ownLineMeterOf, payerPlanOf } from '../../usage/plan-of.js';
import { subjectKeyOf } from '../../usage/subject.js';
import { RECEIPT_AI_CONSENT_VERSION, receiptAiOn, type ReceiptAiState } from './consent.js';

/**
 * MUT-1013 (epic MUT-1006, Basel 2026-12-02): whether a receipt may go to the AI reader. Every gate is required: the
 * deploy flag (RECEIPT_AI), the uploader's opt-in under the current consent version, a paid plan (Solo, Business,
 * Firm, or a Malafat-covered profile, MUT-1791) on the payer of the receipt's profile, and that payer's monthly AI-read cap. Used by the reader (MUT-1009) and
 * the category suggestion (MUT-1010) before anything is sent; the cap is checked again, atomically, when the read is
 * counted (`meterAiRead`). MUT-1647 (Basel 2026-12-14): Starter reads too (3 a week, 18 a month), and the cap is two
 * windows, the calendar week (Sunday 00:00 Asia/Jerusalem) and the month; a refusal says which. The cheque reader and
 * the statement step use this gate as well, so no document goes to the AI without the person's consent.
 */

/**
 * The plans that read with AI: every plan with an AI-read limit (MUT-1647: Starter too, 3 a week); legacy Freelancer and
 * no plan have none. A Malafat-covered profile reads, capped by the Firm row (MUT-1722 `limitsPlanOf`, MUT-1791).
 */
export const RECEIPT_AI_PLANS: ReadonlySet<UsagePlan> = new Set<UsagePlan>(['starter', 'solo', 'business', 'firm', 'malafat']);

export type ReceiptAiRefusal = 'flag_off' | 'no_uploader' | 'not_opted_in' | 'plan' | 'cap';
/** MUT-1647: the window a cap refusal came from; the week when both are used up. */
export type AiLimitWindow = 'week' | 'month';
export type ReceiptAiVerdict = { ok: true } | { ok: false; reason: Exclude<ReceiptAiRefusal, 'cap'> } | { ok: false; reason: 'cap'; window: AiLimitWindow };

export interface ReceiptAiGateContext {
  flagOn: boolean;
  /** The uploader's stored choice; null when the receipt has no uploader (their account was deleted) or none is known. */
  uploader: Pick<ReceiptAiState, 'consentAt' | 'consentVersion'> | null;
  /** The payer's plan for the receipt's profile (usage/plan-of.ts `payerPlanOf`). */
  plan: UsagePlan;
  /** AI reads counted this month for that payer. */
  used: number;
  /** The payer's AI-read cap this month (`hardCapOf(plan, 'AI_READS')`); null where the plan has none. */
  limit: number | null;
  /** MUT-1647: AI reads counted this calendar week for that payer (absent = 0). */
  weekUsed?: number;
  /** MUT-1647: the payer's AI-read cap this week (`weekCapOf`); null or absent = no weekly cap. */
  weekLimit?: number | null;
  /** Defaults to RECEIPT_AI_CONSENT_VERSION; a consent under another version reads as off. */
  consentVersion?: string;
}

/** Pure. The first refusal in the order of the reasons, so a test reads one cause. */
export function receiptAiGate(ctx: ReceiptAiGateContext): ReceiptAiVerdict {
  if (!ctx.flagOn) return { ok: false, reason: 'flag_off' };
  if (ctx.uploader === null) return { ok: false, reason: 'no_uploader' };
  if (!receiptAiOn(ctx.uploader, ctx.consentVersion ?? RECEIPT_AI_CONSENT_VERSION)) return { ok: false, reason: 'not_opted_in' };
  if (!RECEIPT_AI_PLANS.has(ctx.plan)) return { ok: false, reason: 'plan' };
  if (ctx.weekLimit != null && (ctx.weekUsed ?? 0) >= ctx.weekLimit) return { ok: false, reason: 'cap', window: 'week' };
  if (ctx.limit === null || ctx.used >= ctx.limit) return { ok: false, reason: 'cap', window: 'month' };
  return { ok: true };
}

export type ReceiptAiGateStore = Pick<LedgerStore, 'billing' | 'memberships' | 'organizations' | 'integrations' | 'planLimits' | 'users' | 'usage'>;

export interface LoadedReceiptAiGate extends ReceiptAiGateContext {
  /** The payer the AI read counts to (usage/subject.ts). */
  subjectKey: string;
}

/**
 * Loads the gate's context for a receipt on `organization` uploaded by `uploaderUserId`. With the flag off it reads
 * nothing. The plan and the cap are the payer's of the receipt's profile: for an accountant uploading into a client's
 * books, the client's (ux.md §3.14); the opt-in is the uploader's.
 */
export async function loadReceiptAiGate(store: ReceiptAiGateStore, input: { organization: Organization; uploaderUserId: string | null }, now: Date, flagOn: boolean): Promise<LoadedReceiptAiGate> {
  if (!flagOn) return { flagOn, uploader: null, plan: 'none', used: 0, limit: null, weekUsed: 0, weekLimit: null, subjectKey: subjectKeyOf(input.organization) };
  // MUT-2630: a business with its own line reads against its own meter and limits.
  const own = await ownLineMeterOf(store, input.organization, now);
  const subjectKey = own?.subjectKey ?? subjectKeyOf(input.organization);
  const [uploader, plan, limits, counters, weekUsed] = await Promise.all([
    input.uploaderUserId ? store.users.receiptAiOf(input.uploaderUserId) : null,
    own ? own.plan : payerPlanOf(store, input.organization, now),
    own ? own.limits! : limitsOf(store, now),
    store.usage.countersFor(subjectKey, [usageMonthOf(now)]),
    store.usage.weekCountOf(subjectKey, usageWeekOf(now), 'AI_READS'),
  ]);
  const used = counters.find((c) => c.meter === 'AI_READS')?.count ?? 0;
  return { flagOn, uploader, plan, used, limit: hardCapOf(plan, 'AI_READS', null, limits), weekUsed, weekLimit: weekCapOf(plan, 'AI_READS', limits), subjectKey };
}
