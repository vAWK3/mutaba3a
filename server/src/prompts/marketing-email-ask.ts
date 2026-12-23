import type { ConsentAnswerRecord, LedgerStore } from '../repositories/ports.js';
import { MARKETING_EMAIL_ID } from '../consent/marketing-email.js';

/**
 * MUT-2381 (epic MUT-2316, ADR-724 addendum): a self-service sign-up that left the marketing box off is asked once more,
 * inside the sign-up flow. Whether it was asked lives in `users.prompts` under `marketingEmail`, so every device agrees;
 * the first step of any kind ends the ask for good, and the first answer is the answer. Only `accept` writes a consent,
 * and only over the sign-up's own no; seeing the ask, or saying no to it, records no consent and no history.
 */
export const MARKETING_ASK_KEY = 'marketingEmail';
export const MARKETING_ASK_MOMENT_ID = 'ask.marketing_email';
export const MARKETING_ASK_DAYS = 7;
export const MARKETING_ASK_STEPS = ['shown', 'accept', 'decline'] as const;
export type MarketingAskStep = (typeof MARKETING_ASK_STEPS)[number];

type Answer = Pick<ConsentAnswerRecord, 'choice' | 'source' | 'answeredAt'>;

/** The answer the ask is about: the no the person left on the self-service sign-up screen. */
export const isSignupNo = (answer: Pick<Answer, 'choice' | 'source'> | null | undefined): boolean => answer?.choice === 'no' && answer.source === 'signup';

function recordOf(stored: unknown): Record<string, unknown> {
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
}

const askState = (prompts: unknown) => recordOf(recordOf(prompts)[MARKETING_ASK_KEY]);
const spent = (state: Record<string, unknown>): boolean => typeof state.stoppedAt === 'string';

export interface MarketingAskTaken {
  /** `users.prompts` after the step; null when nothing changes. */
  prompts: Record<string, unknown> | null;
  /** The step counted now, for the first time for this person. */
  counted: boolean;
  /** Record the yes. */
  record: boolean;
  /** The ask has been shown or answered, now or before (the ledger's one `shown` row is due). */
  spent: boolean;
}

/** One step on the stored state and the latest answer, read under the person's row lock. Pure, shared by both stores. */
export function takeMarketingAskStep(prompts: unknown, answer: Pick<Answer, 'choice' | 'source'> | null, step: MarketingAskStep, at: Date): MarketingAskTaken {
  const state = askState(prompts);
  const was = spent(state);
  const mark = step === 'shown' ? 'shownAt' : 'answeredAt';
  // Never asked and nothing to ask about (ticked, no answer, opened by someone else): the step means nothing.
  if ((!was && !isSignupNo(answer)) || typeof state[mark] === 'string') return { prompts: null, counted: false, record: false, spent: was };
  const next = {
    ...state,
    timesShown: 1,
    hiddenUntil: null,
    lastAnswer: step === 'accept' ? 'accept' : step === 'decline' ? 'stop' : (state.lastAnswer ?? null),
    stoppedAt: was ? state.stoppedAt : at.toISOString(),
    [mark]: at.toISOString(),
  };
  return { prompts: { ...recordOf(prompts), [MARKETING_ASK_KEY]: next }, counted: true, record: step === 'accept' && isSignupNo(answer), spent: true };
}

/**
 * GET /v1/me: whether to ask now. The answers are the ones Me already read; the prompts and the operator's switch are
 * read only for a sign-up's no of the last 7 days, so nobody else costs a query.
 */
export async function marketingAskDue(store: Pick<LedgerStore, 'reminders' | 'moments'>, userId: string, answers: readonly ConsentAnswerRecord[], now: Date): Promise<boolean> {
  const answer = answers.find((a) => a.consentId === MARKETING_EMAIL_ID);
  if (!answer || !isSignupNo(answer) || now.getTime() - answer.answeredAt.getTime() > MARKETING_ASK_DAYS * 86_400_000) return false;
  const [prompts, switches] = await Promise.all([store.reminders.userPromptsOf(userId), store.moments.switches()]);
  return !spent(askState(prompts)) && !switches.some((s) => s.momentId === MARKETING_ASK_MOMENT_ID && !s.enabled);
}
