import { promptPolicy, resolvePrompt, windowEnded } from './policy.js';

/**
 * MUT-1647 (brief §4.1 S4, Basel 2026-12-14, decisions 4, 5, 12-15): which of the three AI reading asks is due now.
 * Pure; the server decides and the clients only render.
 *
 *   start   a full step: the last step of signup, or a one-time start screen for people who signed up before
 *   review  one line in the review of a receipt or cheque whose OCR missed a field (the client has the document)
 *   home    the agreement drawer on Home, led by the person's count of documents with missing fields
 *
 * The state is ADR-383's `users.prompts.receiptAi` (policy key `receiptAi`, windowDays 365, maxShows 3): one counter
 * for the three. Nothing is due while AI reading is on, unavailable to the person, or within 30 days of turning it off
 * in Settings. Next = the first of start → review → home not used in the window, each after its gap since the last
 * show: review 3 days, home 14 days, start 14 days (none when it opens a window). Review needs room in the person's own
 * AI reads; when it has been due 30 days and never shown (no document with a gap came), home goes first.
 */
export const RECEIPT_AI_ASK_KEY = 'receiptAi';
export const RECEIPT_AI_APPROACHES = ['start', 'review', 'home'] as const;
export type ReceiptAiApproach = (typeof RECEIPT_AI_APPROACHES)[number];

/** Gaps since the last show, in days. */
export const REVIEW_GAP_DAYS = 3;
export const HOME_GAP_DAYS = 14;
export const START_GAP_DAYS = 14;
/** Quiet days after the person turned AI reading off in Settings (decision 12). */
export const QUIET_AFTER_OFF_DAYS = 30;
/** Days review may wait for a document with a gap before home goes first (decision 13). */
export const REVIEW_WAIT_DAYS = 30;

const DAY_MS = 86_400_000;
const POLICY = promptPolicy(RECEIPT_AI_ASK_KEY)!;

export interface ReceiptAiAskState {
  /** Shows in the current window (0 once it has ended). */
  timesShown: number;
  windowStartedAt: Date | null;
  /** The last show, kept across windows (start's gap). */
  lastShownAt: Date | null;
  /** The approaches shown in the current window. */
  used: readonly ReceiptAiApproach[];
  /** When AI reading was last turned off in Settings. */
  offAt: Date | null;
}

export interface ReceiptAiAskFacts {
  /** The person may be asked at all: RECEIPT_AI on, a plan with AI reads on one of their profiles, AI reading off. */
  askable: boolean;
  /** The person's own AI reads are not used up (the review line only shows where the AI would read). */
  reviewRoom: boolean;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function date(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time);
}

const isApproach = (value: unknown): value is ReceiptAiApproach => typeof value === 'string' && (RECEIPT_AI_APPROACHES as readonly string[]).includes(value);

/** The ask's state out of `users.prompts`, with an ended window already reset; anything malformed reads as never asked. */
export function receiptAiAskStateOf(stored: unknown, now: Date): ReceiptAiAskState {
  const value = record(record(stored)[RECEIPT_AI_ASK_KEY]);
  const base = resolvePrompt(stored, RECEIPT_AI_ASK_KEY);
  const ended = windowEnded(base.windowStartedAt, POLICY, now);
  const used = Array.isArray(value.used) ? value.used.filter(isApproach) : [];
  return {
    timesShown: ended ? 0 : base.timesShown,
    windowStartedAt: ended ? null : date(base.windowStartedAt),
    lastShownAt: date(value.lastShownAt),
    used: ended ? [] : [...new Set(used)],
    offAt: date(value.offAt),
  };
}

const since = (from: Date | null, now: Date, days: number) => from === null || now.getTime() >= from.getTime() + days * DAY_MS;

/** The approach due now, or null. */
export function nextReceiptAiAsk(state: ReceiptAiAskState, facts: ReceiptAiAskFacts, now: Date): ReceiptAiApproach | null {
  if (!facts.askable) return null;
  if (state.offAt !== null && !since(state.offAt, now, QUIET_AFTER_OFF_DAYS)) return null;
  if (POLICY.maxShows !== null && state.timesShown >= POLICY.maxShows) return null;
  const left = RECEIPT_AI_APPROACHES.filter((approach) => !state.used.includes(approach));
  const first = left[0];
  if (first === undefined) return null;
  const last = state.lastShownAt;
  if (first === 'start') return state.timesShown === 0 || since(last, now, START_GAP_DAYS) ? 'start' : null;
  if (first === 'home') return since(last, now, HOME_GAP_DAYS) ? 'home' : null;
  // Review comes next: it waits for its gap and for room to read; after 30 days due and never shown, home goes first.
  const overdue = since(last, now, REVIEW_GAP_DAYS + REVIEW_WAIT_DAYS);
  if (overdue && left.includes('home') && since(last, now, HOME_GAP_DAYS)) return 'home';
  return since(last, now, REVIEW_GAP_DAYS) && facts.reviewRoom ? 'review' : null;
}

/** `receiptAiAskStateOf` then `nextReceiptAiAsk`. */
export function receiptAiAskOf(stored: unknown, facts: ReceiptAiAskFacts, now: Date): ReceiptAiApproach | null {
  return nextReceiptAiAsk(receiptAiAskStateOf(stored, now), facts, now);
}

/** Whether the state alone already rules every approach out (spent, or quiet after Settings): no facts need reading. */
export function receiptAiAskClosed(stored: unknown, now: Date): boolean {
  const state = receiptAiAskStateOf(stored, now);
  return (POLICY.maxShows !== null && state.timesShown >= POLICY.maxShows) || (state.offAt !== null && !since(state.offAt, now, QUIET_AFTER_OFF_DAYS));
}

const MOMENT_IDS: Readonly<Record<ReceiptAiApproach, string>> = { start: 'ask.receipt_ai.start', review: 'ask.receipt_ai.review', home: 'ask.receipt_ai.home' };

/** The moments catalog entry of an approach (three entries, one counter). */
export const momentOfApproach = (approach: ReceiptAiApproach): string => MOMENT_IDS[approach];

/** The approach a moments catalog id stands for, or null for any other moment. */
export function approachOfMoment(momentId: string): ReceiptAiApproach | null {
  return RECEIPT_AI_APPROACHES.find((approach) => MOMENT_IDS[approach] === momentId) ?? null;
}
