import { describe, expect, it } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import { ME_KEY } from '../../session/me';
import { me } from '../../__tests__/harness';
import { clearReceiptAiAsk, receiptAiAskIs, receiptAiLimitLineOf } from '../receiptAi';
import { aiStepDue } from '../../pages/auth/signupPath';

/** MUT-1647: the portal's rules for the AI reading ask and the limit line. Pure. */
type ReceiptAi = NonNullable<ReturnType<typeof me>['receiptAi']>;
const state = (over: Partial<ReceiptAi> = {}): ReceiptAi => ({ on: false, available: true, offer: false, ask: 'start', missedCount: 0, cap: { used: 0, limit: 3, level: 'ok', resetsOn: '2026-12-20', window: 'week' }, ...over });
const person = (receiptAi: ReceiptAi | undefined, plan: string | null = 'starter') => ({ ...me(), receiptAi, plan: plan ? { current: plan, businesses: null, soloTrialOffer: null } : null }) as unknown as ReturnType<typeof me>;

describe('which ask is due', () => {
  it('reads /v1/me receiptAi.ask; an older API without it is none', () => {
    expect(receiptAiAskIs(person(state()), 'start')).toBe(true);
    expect(receiptAiAskIs(person(state()), 'home')).toBe(false);
    expect(receiptAiAskIs(person(undefined), 'start')).toBe(false);
    expect(receiptAiAskIs(null, 'review')).toBe(false);
  });

  it('PT1: the signup step comes only while the ask is start', () => {
    expect(aiStepDue(state())).toBe(true);
    expect(aiStepDue(state({ ask: 'review' }))).toBe(false);
    expect(aiStepDue(state({ ask: null }))).toBe(false);
    expect(aiStepDue(undefined)).toBe(false);
  });

  it('an answered ask is cleared in the cache at once', () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(ME_KEY, person(state({ ask: 'home', missedCount: 4 })));
    clearReceiptAiAsk(queryClient);
    expect(queryClient.getQueryData<ReturnType<typeof me>>(ME_KEY)?.receiptAi).toMatchObject({ ask: null, offer: false, missedCount: 0 });
  });
});

describe('PT14/PT15: the limit line', () => {
  const owner = { role: 'OWNER' as const, owned: true };
  it('a Starter owner: the week, its reset day and See plans', () => {
    expect(receiptAiLimitLineOf(person(state({ on: true, ask: null })), owner)).toEqual({ key: 'hosted.receiptAi.limitWeek', resetsOn: '2026-12-20', window: 'week', seePlans: true });
  });

  it('a paid plan reads the month; no See plans', () => {
    const cap = { used: 100, limit: 100, level: 'at_cap' as const, resetsOn: '2027-01-01', window: 'month' as const };
    expect(receiptAiLimitLineOf(person(state({ cap }), 'solo'), owner)).toEqual({ key: 'hosted.receiptAi.atCap', resetsOn: '2027-01-01', window: 'month', seePlans: false });
  });

  it('someone who cannot upgrade, or with no cap of their own: no See plans, and no day without a cap', () => {
    expect(receiptAiLimitLineOf(person(state()), { role: 'SUBMITTER', owned: false }).seePlans).toBe(false);
    expect(receiptAiLimitLineOf(person(state({ cap: null })), owner)).toEqual({ key: 'hosted.receiptAi.limitUsed', resetsOn: null, window: null, seePlans: true });
  });
});
