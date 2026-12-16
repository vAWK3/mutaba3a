import type { QueryClient } from '@tanstack/react-query';
import type { HostedProfile, Me } from '../api/client';
import { ME_KEY } from '../session/me';

/** MUT-1011: what `/v1/me` says of AI receipt reading (MUT-1013). */
export type ReceiptAiState = NonNullable<Me['receiptAi']>;

/** The server's answer to a change (the switch, the offer's two buttons) written into the cached person, so every reader of `me` agrees at once. */
export function setReceiptAiInMe(queryClient: QueryClient, answer: ReceiptAiState): void {
  queryClient.setQueryData<Me>(ME_KEY, (me) => (me ? { ...me, receiptAi: answer } : me));
}

/** MUT-1647: the three AI reading asks (start, review, home) and where an answer was given. */
export type ReceiptAiApproach = NonNullable<ReceiptAiState['ask']>;
export type ReceiptAiAnswerPlace = 'onboarding' | 'prompt' | 'settings';

/** MUT-1647: the ask `approach` is the one due now (an older API without `ask` reads as none). */
export function receiptAiAskIs(me: Pick<Me, 'receiptAi'> | null | undefined, approach: ReceiptAiApproach): boolean {
  return me?.receiptAi?.ask === approach;
}

/** MUT-1647: an answered ask is gone here at once (one per window; the next /v1/me says what comes next). */
export function clearReceiptAiAsk(queryClient: QueryClient): void {
  queryClient.setQueryData<Me>(ME_KEY, (me) => (me?.receiptAi ? { ...me, receiptAi: { ...me.receiptAi, ask: null, offer: false, missedCount: 0 } } : me));
}

export interface ReceiptAiLimitLine {
  /** `limitWeek` and `atCap` take `{date}`; `limitUsed` (no cap of the person's own to read the day from) takes none. */
  key: 'hosted.receiptAi.limitWeek' | 'hosted.receiptAi.atCap' | 'hosted.receiptAi.limitUsed';
  /** `YYYY-MM-DD` the reads come back; null with `limitUsed`. */
  resetsOn: string | null;
  window: 'week' | 'month' | null;
  /** See plans: a Starter owner of this profile (the one who can upgrade). */
  seePlans: boolean;
}

/**
 * MUT-1647 (option A's quiet line): what the review says under the fields when the AI was not asked because the reads
 * were used up (`aiSkipped: 'limit'`). The day is the person's own window's (`receiptAi.cap`); See plans only for a
 * Starter owner.
 */
export function receiptAiLimitLineOf(me: Pick<Me, 'receiptAi' | 'plan'>, profile: Pick<HostedProfile, 'role' | 'owned'> | null): ReceiptAiLimitLine {
  const cap = me.receiptAi?.cap ?? null;
  const owner = profile !== null && (profile.role === 'OWNER' || (profile.role === null && profile.owned === true));
  const seePlans = owner && me.plan?.current === 'starter';
  if (!cap) return { key: 'hosted.receiptAi.limitUsed', resetsOn: null, window: null, seePlans };
  return { key: cap.window === 'week' ? 'hosted.receiptAi.limitWeek' : 'hosted.receiptAi.atCap', resetsOn: cap.resetsOn, window: cap.window, seePlans };
}
