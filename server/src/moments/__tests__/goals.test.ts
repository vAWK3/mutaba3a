import { describe, expect, it } from 'vitest';
import type { GoalFactsRepository, MomentEventRecord } from '../../repositories/ports.js';
import { MemoryMoments } from '../../repositories/memory-moments.js';
import { MOMENTS_CATALOG, momentEntry } from '../catalog.js';
import { cohortsOf, GOAL_LOOKBACK_DAYS, GOAL_RULES, goalRuleOf, goalWindowDaysOf, runGoals, type GoalFact } from '../goals.js';
import { holdoutRow } from '../holdout.js';
import { ledgerRow } from '../ledger.js';

/** MUT-1232 (ADR-444): the goal rules and the nightly run, over the memory ledger and a stand-in for the product's tables. */
const DAY = 86_400_000;
const NOW = new Date('2026-12-05T02:00:00Z');
const at = (days: number) => new Date(NOW.getTime() + days * DAY);
const SIMA = '11111111-1111-4111-8111-111111111111';
const AMAL = '22222222-2222-4222-8222-222222222222';
const RAMI = '33333333-3333-4333-8333-333333333333';

class Facts implements GoalFactsRepository {
  calls: GoalFact[] = [];
  constructor(private readonly times_: Record<string, Array<{ userId: string; at: Date }>>) {}
  times: GoalFactsRepository['times'] = async (fact, userIds, from, to) => {
    this.calls.push(fact);
    const key = fact.kind === 'consent' ? `consent:${fact.consentId}` : fact.kind;
    return (this.times_[key] ?? []).filter((t) => userIds.includes(t.userId) && t.at >= from && t.at <= to);
  };
}

const shown = (userId: string, momentId: string, when: Date, id = `s-${userId}-${momentId}`): MomentEventRecord => ledgerRow({ userId, entry: momentEntry(momentId)!, kind: 'shown', channel: 'portal', at: when, clientEventId: id });

async function run(rows: MomentEventRecord[], facts: Facts) {
  const moments = new MemoryMoments();
  await moments.record(rows);
  const result = await runGoals({ store: { moments, goalFacts: facts }, now: NOW });
  return { result, moments, goals: (await moments.rowsSince(new Date(0), ['goal'])).sort((a, b) => a.userId.localeCompare(b.userId)) };
}

describe('the catalog and its goals', () => {
  it('names a goal and a window for every moment, and has a rule for every goal', () => {
    for (const m of MOMENTS_CATALOG.moments) {
      expect(m.goal, `${m.id} names a goal`).toBeDefined();
      expect(goalRuleOf(m), `${m.id}: no rule for goal ${m.goal}`).not.toBeNull();
      expect(goalWindowDaysOf(m), m.id).toBeGreaterThanOrEqual(1);
      expect(goalWindowDaysOf(m), m.id).toBeLessThanOrEqual(GOAL_LOOKBACK_DAYS);
    }
  });

  it('has no rule that no moment uses, and measures every discovery goal from the product’s data unless only the device knows it', () => {
    const used = new Set(MOMENTS_CATALOG.moments.map((m) => m.goal));
    expect(Object.keys(GOAL_RULES).filter((id) => !used.has(id))).toEqual([]);
    const notComparable = MOMENTS_CATALOG.moments.filter((m) => m.class === 'discovery' && goalRuleOf(m)?.comparable === false).map((m) => m.id);
    // MUT-1209: the voice card (only the phone knows Add to Siri) and four catalog tips whose act has no goal fact yet
    // (Malafat link, co-owner invite, Tax Authority connection, agent connection) count Show me how (`moment_accepted`).
    // ask.business_type (MUT-1409): saving the type on the card is the act, so the person's own answer is the measure.
    expect(notComparable).toEqual(['ask.app_lock', 'tip.voice', 'tip.widgets', 'tip.malafat', 'tip.co_owners', 'tip.tax_authority', 'tip.claude', 'ask.business_type']);
  });

  it('measures the goals the ticket names from the product’s tables', () => {
    const fact = (id: string) => {
      const rule = GOAL_RULES[id]!;
      return rule.comparable ? rule.fact(momentEntry(id === 'consent_answered' ? 'consent.usage_analytics' : 'tip.scan')!) : null;
    };
    expect(fact('receipt_scanned')).toEqual({ kind: 'receipt' });
    expect(fact('push_enabled')).toEqual({ kind: 'push_device' });
    expect(fact('accountant_invited')).toEqual({ kind: 'accountant_grant' });
    expect(fact('portal_signed_in')).toEqual({ kind: 'portal_session' });
    expect(fact('consent_answered')).toEqual({ kind: 'consent', consentId: 'usage_analytics' });
    expect(fact('marketing_email_on')).toEqual({ kind: 'consent', consentId: 'marketing_email', source: 'signup_ask' });
    expect(GOAL_RULES['rhythm_set']).toMatchObject({ comparable: false, ledger: 'accepted' });
  });
});

describe('cohortsOf', () => {
  it('takes the first exposure per person, moment and group, and ignores old rows and other suppressions', () => {
    const entry = momentEntry('tip.scan')!;
    const rows = [
      shown(SIMA, 'tip.scan', at(-5), 'a'),
      shown(SIMA, 'tip.scan', at(-9), 'b'),
      shown(AMAL, 'tip.scan', at(-200), 'c'),
      holdoutRow({ userId: RAMI, entry, channel: 'portal', at: at(-3) }),
      ledgerRow({ userId: AMAL, entry, kind: 'suppressed', channel: 'portal', at: at(-2), clientEventId: 'x', meta: { reason: 'expired' } }),
    ];
    const cohorts = cohortsOf(rows, at(-GOAL_LOOKBACK_DAYS));
    expect(cohorts.map((c) => [c.userId, c.group, c.start.getTime()])).toEqual([
      [SIMA, 'shown', at(-9).getTime()],
      [RAMI, 'holdout', at(-3).getTime()],
    ]);
  });
});

describe('POST /jobs/v1/moments/goals logic (runGoals)', () => {
  it('writes a goal row for a person who reached the goal inside the window, with the cohort start as its time', async () => {
    const facts = new Facts({ receipt: [{ userId: SIMA, at: at(-7) }] });
    const { result, goals } = await run([shown(SIMA, 'tip.scan', at(-10))], facts);
    expect(result).toMatchObject({ cohorts: 1, reached: 1, written: 1 });
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({ userId: SIMA, momentId: 'tip.scan', kind: 'goal', meta: { group: 'shown', goal: 'receipt_scanned', achievedAt: at(-7).toISOString() } });
    expect(goals[0]!.at.getTime()).toBe(at(-10).getTime());
  });

  it('does not count a goal before the moment was shown or after its window (14 days)', async () => {
    const facts = new Facts({
      receipt: [
        { userId: SIMA, at: at(-12) },
        { userId: AMAL, at: at(-1) },
      ],
    });
    const { result } = await run([shown(SIMA, 'tip.scan', at(-10)), shown(AMAL, 'tip.scan', at(-20))], facts);
    expect(result).toMatchObject({ cohorts: 2, reached: 0, written: 0 });
  });

  it('follows the held-out people the same way: the window opens at their would-have-been row', async () => {
    const entry = momentEntry('tip.scan')!;
    const facts = new Facts({
      receipt: [
        { userId: SIMA, at: at(-4) },
        { userId: RAMI, at: at(-6) },
      ],
    });
    const { goals } = await run([shown(SIMA, 'tip.scan', at(-8)), holdoutRow({ userId: RAMI, entry, channel: 'phone', at: at(-9) })], facts);
    expect(goals.map((g) => [g.userId, g.meta?.['group']])).toEqual([
      [SIMA, 'shown'],
      [RAMI, 'holdout'],
    ]);
  });

  it('is idempotent: a second run, and a retry, write nothing new', async () => {
    const facts = new Facts({ receipt: [{ userId: SIMA, at: at(-7) }] });
    const moments = new MemoryMoments();
    await moments.record([shown(SIMA, 'tip.scan', at(-10))]);
    const first = await runGoals({ store: { moments, goalFacts: facts }, now: NOW });
    const second = await runGoals({ store: { moments, goalFacts: facts }, now: NOW });
    expect(first.written).toBe(1);
    expect(second).toMatchObject({ reached: 1, written: 0 });
    expect(await moments.rowsSince(new Date(0), ['goal'])).toHaveLength(1);
  });

  it('writes a goal reached later on a later night (a window still open is checked again)', async () => {
    const moments = new MemoryMoments();
    await moments.record([shown(SIMA, 'tip.scan', at(-5))]);
    expect((await runGoals({ store: { moments, goalFacts: new Facts({}) }, now: NOW })).written).toBe(0);
    const later = new Facts({ receipt: [{ userId: SIMA, at: at(-1) }] });
    expect((await runGoals({ store: { moments, goalFacts: later }, now: NOW })).written).toBe(1);
  });

  it('counts a consent moment by its own consent id', async () => {
    const facts = new Facts({ 'consent:usage_analytics': [{ userId: SIMA, at: at(-2) }], 'consent:notifications_desk': [{ userId: AMAL, at: at(-2) }] });
    const { goals } = await run([shown(SIMA, 'consent.usage_analytics', at(-3)), shown(AMAL, 'consent.usage_analytics', at(-3))], facts);
    expect(goals.map((g) => g.userId)).toEqual([SIMA]);
  });

  it('counts a device-only goal from the person’s own accept answer inside the window, and a push from its `opened`', async () => {
    const lock = momentEntry('ask.app_lock')!;
    const push = momentEntry('push.accountant_message')!;
    const rows = [
      shown(SIMA, 'ask.app_lock', at(-4)),
      ledgerRow({ userId: SIMA, entry: lock, kind: 'answered', channel: 'phone', at: at(-4), clientEventId: 'ans1', answer: 'accept' }),
      shown(AMAL, 'ask.app_lock', at(-4)),
      ledgerRow({ userId: AMAL, entry: lock, kind: 'answered', channel: 'phone', at: at(-4), clientEventId: 'ans2', answer: 'stop' }),
      ledgerRow({ userId: RAMI, entry: push, kind: 'sent', channel: 'push_server', at: at(-3), clientEventId: 'p1' }),
      ledgerRow({ userId: RAMI, entry: push, kind: 'opened', channel: 'push_server', at: at(-3), clientEventId: 'p2' }),
    ];
    const { goals } = await run(rows, new Facts({}));
    expect(goals.map((g) => [g.userId, g.momentId])).toEqual([
      [SIMA, 'ask.app_lock'],
      [RAMI, 'push.accountant_message'],
    ]);
  });

  it('never gives a held-out person a goal for a goal only the device knows', async () => {
    const lock = momentEntry('ask.app_lock')!;
    const { result } = await run([holdoutRow({ userId: SIMA, entry: lock, channel: 'phone', at: at(-3) })], new Facts({}));
    expect(result.cohorts).toBe(0);
  });
});
