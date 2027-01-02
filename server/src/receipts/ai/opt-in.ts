import { readOnlyAmong } from '../../auth/billing-gate.js';
import { acceptedCurrent } from '../../consent/view.js';
import { ApiError } from '../../errors.js';
import { promptPolicy } from '../../prompts/policy.js';
import { RECEIPT_AI_ASK_KEY, type ReceiptAiApproach } from '../../prompts/receipt-ai-ask.js';
import type { AuditEventInput, ExpenseReceiptRecord, LedgerStore, ReceiptSuggestion } from '../../repositories/ports.js';
import { RECEIPT_AI_AGREEMENT_ID, RECEIPT_AI_CONSENT_VERSION, receiptAiOn } from './consent.js';
import { loadReceiptAiGate, RECEIPT_AI_PLANS, type ReceiptAiGateStore } from './gate.js';
import { aiAvailableFrom, loadProfileEntitlements, receiptAiAskFor } from './view.js';

/**
 * MUT-1013 (epic MUT-1006): turning AI receipt reading on and off, and the review offer's two answers.
 *
 *  - On records the consent time and the current consent version, with `user.receipt_ai_changed` in every profile the
 *    person belongs to; off clears both. Only for a person one of whose profiles is on a plan with AI reads: Starter,
 *    Solo, Business or Firm (MUT-1647; 403 PLAN_REQUIRED otherwise; turning off is always allowed), and who said yes to the current `receipt_ai`
 *    agreement (MUT-1253, 409 AI_AGREEMENT_REQUIRED otherwise; checked before `readFirst` and the backfill, so
 *    nothing is read or claimed without it).
 *  - From the offer, `readFirst` names the receipt the offer was on: it must be the person's own To-review receipt
 *    (404 otherwise), and it is asked for first.
 *  - The first time it is turned on (Basel, 2026-12-02), the person's To-review receipts from the last 30 days that
 *    still miss date, total or vendor are asked for once, up to each payer's remaining AI reads (`claimReceiptAiBackfill`
 *    makes it once, ever). The reader (MUT-1009) re-checks the gate and counts each read when it runs.
 *  - MUT-1647: `at` (onboarding, prompt, settings) and `approach` go in the audit row. A yes from the ask that is due
 *    (`approach` equal to `receiptAi.ask`) records `accept` on it; turning off records `turn_off` (no show spent, 30
 *    quiet days). The agreement answer is never touched (ADR-386): a later yes turns on without asking it again.
 */

/** MUT-1009's door: mark these receipts for an AI read and enqueue them. Returns the ids it took. */
export interface ReceiptAiRequester {
  requestAiReads(receiptIds: readonly string[], now: Date): Promise<string[]>;
}

export const BACKFILL_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The reader's trigger, for the backfill: date, total or vendor still missing. */
export function missesAiField(suggested: ReceiptSuggestion | null): boolean {
  return !suggested?.transferNotSpent && (!suggested?.date || !suggested.totalMinor || !suggested.vendorName);
}

export type OptInStore = ReceiptAiGateStore & Pick<LedgerStore, 'expenseReceipts' | 'memberships' | 'reminders' | 'integrations' | 'billing' | 'billingDetails'>;

/** MUT-1647: where the answer was given. */
export type ReceiptAiAnswerPlace = 'onboarding' | 'prompt' | 'settings';

export interface SetReceiptAiInput {
  userId: string;
  on: boolean;
  readFirst?: string | undefined;
  /** MUT-1647: where the answer was given (default settings) and the ask it came from. */
  at?: ReceiptAiAnswerPlace | undefined;
  approach?: ReceiptAiApproach | undefined;
  /** MUT-1647: RECEIPT_AI is on here (the ask is judged only then); default true. */
  flagOn?: boolean;
  requestId: string | null;
  now: Date;
  /** BILLING_GATE: receipts of a business that takes no writes are left as they are (MUT-2869). */
  billingGate?: boolean;
}

export interface SetReceiptAiOutcome {
  /** The receipts asked for (readFirst first, then the backfill); empty when nothing was. */
  requested: string[];
}

/**
 * `sessionStore` writes the person's own row (guarded); `store` reads receipts and the payers' plans across the
 * person's profiles (unguarded, like the reader's job).
 */
export async function setReceiptAi(deps: { sessionStore: Pick<LedgerStore, 'users' | 'consents' | 'reminders'>; store: OptInStore; requester: ReceiptAiRequester | null }, input: SetReceiptAiInput): Promise<SetReceiptAiOutcome> {
  const { sessionStore, store, requester } = deps;
  const { userId, now } = input;
  const current = await sessionStore.users.receiptAiOf(userId);
  if (!current) throw new ApiError('NOT_FOUND', 'No such person');
  const answered = { at: input.at ?? 'settings', ...(input.approach ? { approach: input.approach } : {}) };

  if (!input.on) {
    if (input.readFirst) throw new ApiError('VALIDATION_FAILED', 'readFirst goes with on: true', { field: 'readFirst' });
    if (current.consentAt !== null || current.consentVersion !== null) {
      await sessionStore.users.setReceiptAi(userId, null, now, await auditRows(store, userId, false, input.requestId, answered));
      // Settings off: the ask keeps quiet 30 days and spends nothing (decision 12).
      await sessionStore.reminders.answerUserPrompt({ userId, key: RECEIPT_AI_ASK_KEY, policy: ASK_POLICY, answer: 'turn_off', at: now });
    }
    return { requested: [] };
  }

  if (!aiAvailableFrom((await loadProfileEntitlements(store, userId, now)).flatMap((p) => (p.entitlement ? [p.entitlement] : [])))) {
    throw new ApiError('PLAN_REQUIRED', 'AI reading needs a plan with AI reads');
  }
  if (!acceptedCurrent(await sessionStore.consents.answersOf(userId), RECEIPT_AI_AGREEMENT_ID)) {
    throw new ApiError('AI_AGREEMENT_REQUIRED', 'Agree to AI reading first (PUT /v1/me/consents/receipt_ai)');
  }
  const first = input.readFirst ? await ownToReview(store, userId, input.readFirst) : null;
  if (input.readFirst && !first) throw new ApiError('NOT_FOUND', 'No such receipt to review');

  if (!receiptAiOn(current)) {
    // The ask that is due is judged before the switch moves (once on, nothing is due).
    const due = input.approach ? await receiptAiAskFor(store, userId, now, input.flagOn ?? true) : null;
    await sessionStore.users.setReceiptAi(userId, { version: RECEIPT_AI_CONSENT_VERSION }, now, await auditRows(store, userId, true, input.requestId, answered));
    if (due !== null && due === input.approach) await sessionStore.reminders.answerUserPrompt({ userId, key: RECEIPT_AI_ASK_KEY, policy: ASK_POLICY, answer: 'accept', at: now, approach: due });
  }
  if (!requester) return { requested: [] };

  const candidates: ExpenseReceiptRecord[] = first ? [first] : [];
  // AC10: once, ever. Claimed only where a reader can take the receipts, so it still runs once the reader is there.
  if (await sessionStore.users.claimReceiptAiBackfill(userId, now)) {
    const since = new Date(now.getTime() - BACKFILL_DAYS * DAY_MS);
    const waiting = (await store.expenseReceipts.listAiBackfillCandidates(userId, since)).filter((r) => r.id !== first?.id && missesAiField(r.suggested));
    candidates.push(...waiting);
  }
  const unpaid = await readOnlyAmong(store, [...new Set(candidates.map((r) => r.organizationId))], { now, enforced: input.billingGate === true });
  const ids = await withinCaps(store, candidates.filter((r) => !unpaid.has(r.organizationId)), now);
  return { requested: ids.length > 0 ? await requester.requestAiReads(ids, now) : [] };
}

const ASK_POLICY = promptPolicy(RECEIPT_AI_ASK_KEY)!;

/**
 * AC12, MUT-1647: the old review offer's "Not now", kept for older clients: the offer is approach (b) of the ask now, so
 * it records `later` on `review` while review is the ask due, and changes nothing otherwise.
 */
export async function dismissReceiptAiOffer(deps: { sessionStore: Pick<LedgerStore, 'users' | 'reminders'>; store: OptInStore }, userId: string, now: Date): Promise<void> {
  if (!(await deps.sessionStore.users.receiptAiOf(userId))) throw new ApiError('NOT_FOUND', 'No such person');
  if ((await receiptAiAskFor(deps.store, userId, now, true)) !== 'review') return;
  await deps.sessionStore.reminders.answerUserPrompt({ userId, key: RECEIPT_AI_ASK_KEY, policy: ASK_POLICY, answer: 'later', at: now, approach: 'review' });
}

/** The person's own live To-review receipt on a profile they still belong to; null otherwise. */
async function ownToReview(store: OptInStore, userId: string, receiptId: string): Promise<ExpenseReceiptRecord | null> {
  const receipt = await store.expenseReceipts.getUploadedBy(userId, receiptId);
  if (!receipt || receipt.status !== 'READY' || receipt.filingStatus !== 'TO_REVIEW' || receipt.approved !== null) return null;
  const memberships = await store.memberships.listByUser(userId);
  return memberships.some((m) => m.organizationId === receipt.organizationId) ? receipt : null;
}

/**
 * In order, the receipts each payer still has AI reads for this month and this week, whichever room is smaller (and
 * whose profile reads with AI at all): a Starter first turn-on asks for at most the week's 3 (MUT-1647, Basel
 * 2026-12-14). The reader counts each read atomically when it runs; this only keeps the backfill from asking for more
 * than fits.
 */
async function withinCaps(store: OptInStore, receipts: readonly ExpenseReceiptRecord[], now: Date): Promise<string[]> {
  const left = new Map<string, number>();
  const payerOf = new Map<string, string | null>();
  const taken: string[] = [];
  for (const receipt of receipts) {
    if (!payerOf.has(receipt.organizationId)) {
      const organization = await store.organizations.getById(receipt.organizationId);
      // The opt-in was just recorded: only the plan and the cap can refuse here.
      const gate = organization ? await loadReceiptAiGate(store, { organization, uploaderUserId: null }, now, true) : null;
      const room = gate && gate.limit !== null && RECEIPT_AI_PLANS.has(gate.plan) ? Math.max(0, Math.min(gate.limit - gate.used, gate.weekLimit != null ? gate.weekLimit - (gate.weekUsed ?? 0) : Infinity)) : 0;
      payerOf.set(receipt.organizationId, gate?.subjectKey ?? null);
      if (gate && !left.has(gate.subjectKey)) left.set(gate.subjectKey, room);
    }
    const payer = payerOf.get(receipt.organizationId);
    const remaining = payer ? (left.get(payer) ?? 0) : 0;
    if (remaining <= 0) continue;
    left.set(payer!, remaining - 1);
    taken.push(receipt.id);
  }
  return taken;
}

async function auditRows(store: Pick<LedgerStore, 'memberships'>, userId: string, on: boolean, requestId: string | null, answered: { at: ReceiptAiAnswerPlace; approach?: ReceiptAiApproach }): Promise<AuditEventInput[]> {
  return (await store.memberships.listByUser(userId)).map((m) => ({
    organizationId: m.organizationId,
    actorType: 'USER',
    actorId: userId,
    action: 'user.receipt_ai_changed',
    entityType: 'user',
    entityId: userId,
    requestId,
    metadata: on ? { on, consentVersion: RECEIPT_AI_CONSENT_VERSION, ...answered } : { on, ...answered },
  }));
}
