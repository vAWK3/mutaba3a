import { acceptedCurrent } from '../../consent/view.js';
import { ApiError } from '../../errors.js';
import type { AuditEventInput, ExpenseReceiptRecord, LedgerStore, ReceiptSuggestion } from '../../repositories/ports.js';
import { RECEIPT_AI_AGREEMENT_ID, RECEIPT_AI_CONSENT_VERSION, receiptAiOn } from './consent.js';
import { loadReceiptAiGate, RECEIPT_AI_PLANS, type ReceiptAiGateStore } from './gate.js';
import { aiAvailableFrom, loadProfileEntitlements } from './view.js';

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
 */

/** MUT-1009's door: mark these receipts for an AI read and enqueue them. Returns the ids it took. */
export interface ReceiptAiRequester {
  requestAiReads(receiptIds: readonly string[], now: Date): Promise<string[]>;
}

export const BACKFILL_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The reader's trigger, for the backfill: date, total or vendor still missing. */
export function missesAiField(suggested: ReceiptSuggestion | null): boolean {
  return !suggested?.date || !suggested.totalMinor || !suggested.vendorName;
}

export type OptInStore = ReceiptAiGateStore & Pick<LedgerStore, 'expenseReceipts' | 'memberships'>;

export interface SetReceiptAiInput {
  userId: string;
  on: boolean;
  readFirst?: string | undefined;
  requestId: string | null;
  now: Date;
}

export interface SetReceiptAiOutcome {
  /** The receipts asked for (readFirst first, then the backfill); empty when nothing was. */
  requested: string[];
}

/**
 * `sessionStore` writes the person's own row (guarded); `store` reads receipts and the payers' plans across the
 * person's profiles (unguarded, like the reader's job).
 */
export async function setReceiptAi(deps: { sessionStore: Pick<LedgerStore, 'users' | 'consents'>; store: OptInStore; requester: ReceiptAiRequester | null }, input: SetReceiptAiInput): Promise<SetReceiptAiOutcome> {
  const { sessionStore, store, requester } = deps;
  const { userId, now } = input;
  const current = await sessionStore.users.receiptAiOf(userId);
  if (!current) throw new ApiError('NOT_FOUND', 'No such person');

  if (!input.on) {
    if (input.readFirst) throw new ApiError('VALIDATION_FAILED', 'readFirst goes with on: true', { field: 'readFirst' });
    if (current.consentAt !== null || current.consentVersion !== null) await sessionStore.users.setReceiptAi(userId, null, now, await auditRows(store, userId, false, input.requestId));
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

  if (!receiptAiOn(current)) await sessionStore.users.setReceiptAi(userId, { version: RECEIPT_AI_CONSENT_VERSION }, now, await auditRows(store, userId, true, input.requestId));
  if (!requester) return { requested: [] };

  const candidates: ExpenseReceiptRecord[] = first ? [first] : [];
  // AC10: once, ever. Claimed only where a reader can take the receipts, so it still runs once the reader is there.
  if (await sessionStore.users.claimReceiptAiBackfill(userId, now)) {
    const since = new Date(now.getTime() - BACKFILL_DAYS * DAY_MS);
    const waiting = (await store.expenseReceipts.listAiBackfillCandidates(userId, since)).filter((r) => r.id !== first?.id && missesAiField(r.suggested));
    candidates.push(...waiting);
  }
  const ids = await withinCaps(store, candidates, now);
  return { requested: ids.length > 0 ? await requester.requestAiReads(ids, now) : [] };
}

/** AC12: "Not now" under the current consent version. */
export async function dismissReceiptAiOffer(sessionStore: Pick<LedgerStore, 'users'>, userId: string, now: Date): Promise<void> {
  if (!(await sessionStore.users.dismissReceiptAiOffer(userId, RECEIPT_AI_CONSENT_VERSION, now))) throw new ApiError('NOT_FOUND', 'No such person');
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

async function auditRows(store: Pick<LedgerStore, 'memberships'>, userId: string, on: boolean, requestId: string | null): Promise<AuditEventInput[]> {
  return (await store.memberships.listByUser(userId)).map((m) => ({
    organizationId: m.organizationId,
    actorType: 'USER',
    actorId: userId,
    action: 'user.receipt_ai_changed',
    entityType: 'user',
    entityId: userId,
    requestId,
    metadata: on ? { on, consentVersion: RECEIPT_AI_CONSENT_VERSION } : { on },
  }));
}
