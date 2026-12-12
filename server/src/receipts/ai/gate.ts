import { limitsOf } from '../../billing/plan-limits-store.js';
import type { LedgerStore, Organization } from '../../repositories/ports.js';
import { hardCapOf } from '../../usage/caps.js';
import type { UsagePlan } from '../../usage/kinds.js';
import { usageMonthOf } from '../../usage/month.js';
import { payerPlanOf } from '../../usage/plan-of.js';
import { subjectKeyOf } from '../../usage/subject.js';
import { RECEIPT_AI_CONSENT_VERSION, receiptAiOn, type ReceiptAiState } from './consent.js';

/**
 * MUT-1013 (epic MUT-1006, Basel 2026-12-02): whether a receipt may go to the AI reader. Every gate is required: the
 * deploy flag (RECEIPT_AI), the uploader's opt-in under the current consent version, a paid plan (Solo, Business,
 * Firm, or a Malafat-covered profile, MUT-1791) on the payer of the receipt's profile, and that payer's monthly AI-read cap. Used by the reader (MUT-1009) and
 * the category suggestion (MUT-1010) before anything is sent; the cap is checked again, atomically, when the read is
 * counted (`meterAiRead`).
 */

/**
 * The plans that read with AI. Starter never; legacy Freelancer and no plan have no AI-read limit. A Malafat-covered
 * profile reads, capped by the Firm row (MUT-1722 `limitsPlanOf`, MUT-1791: it was left out and never got a read).
 */
export const RECEIPT_AI_PLANS: ReadonlySet<UsagePlan> = new Set<UsagePlan>(['solo', 'business', 'firm', 'malafat']);

export type ReceiptAiRefusal = 'flag_off' | 'no_uploader' | 'not_opted_in' | 'plan' | 'cap';
export type ReceiptAiVerdict = { ok: true } | { ok: false; reason: ReceiptAiRefusal };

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
  /** Defaults to RECEIPT_AI_CONSENT_VERSION; a consent under another version reads as off. */
  consentVersion?: string;
}

/** Pure. The first refusal in the order of the reasons, so a test reads one cause. */
export function receiptAiGate(ctx: ReceiptAiGateContext): ReceiptAiVerdict {
  if (!ctx.flagOn) return { ok: false, reason: 'flag_off' };
  if (ctx.uploader === null) return { ok: false, reason: 'no_uploader' };
  if (!receiptAiOn(ctx.uploader, ctx.consentVersion ?? RECEIPT_AI_CONSENT_VERSION)) return { ok: false, reason: 'not_opted_in' };
  if (!RECEIPT_AI_PLANS.has(ctx.plan)) return { ok: false, reason: 'plan' };
  if (ctx.limit === null || ctx.used >= ctx.limit) return { ok: false, reason: 'cap' };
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
  const subjectKey = subjectKeyOf(input.organization);
  if (!flagOn) return { flagOn, uploader: null, plan: 'none', used: 0, limit: null, subjectKey };
  const [uploader, plan, limits, counters] = await Promise.all([
    input.uploaderUserId ? store.users.receiptAiOf(input.uploaderUserId) : null,
    payerPlanOf(store, input.organization, now),
    limitsOf(store, now),
    store.usage.countersFor(subjectKey, [usageMonthOf(now)]),
  ]);
  const used = counters.find((c) => c.meter === 'AI_READS')?.count ?? 0;
  return { flagOn, uploader, plan, used, limit: hardCapOf(plan, 'AI_READS', null, limits), subjectKey };
}
