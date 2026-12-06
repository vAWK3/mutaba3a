import { describe, expect, it } from 'vitest';
import cases from './fixtures/learn-cases.json' with { type: 'json' };
import { DEFAULT_MOMENTS_BUDGET, scaledTotals, type MomentChannel, type MomentEventKind } from '../budget.js';
import { momentEntry } from '../catalog.js';
import { learnProfile, multiplierOf, parseProfile, PROFILE_MAX_AGE_DAYS, rhythmAllows, type LearnLedgerRow, type MomentProfile } from '../learn.js';

/** MUT-1230 (epic MUT-1222): the learned rhythm and budget multiplier, pure. Vectors in fixtures/learn-cases.json. */
const NOW = new Date(cases.now);

interface CaseRow {
  momentId: string;
  kind: string;
  channel: string;
  answer?: string;
  at: string;
  meta?: Record<string, unknown>;
}
const toRow = (r: CaseRow): LearnLedgerRow => ({ momentId: r.momentId, kind: r.kind as MomentEventKind, channel: r.channel as MomentChannel, answer: r.answer ?? null, at: new Date(r.at), meta: r.meta ?? null });

describe('learnProfile vectors (learn-cases.json)', () => {
  for (const c of cases.cases) {
    it(c.name, () => {
      const profile = learnProfile({ entryTimes: c.entries.map((e) => new Date(e)), ledger: (c.ledger as CaseRow[]).map(toRow) }, NOW);
      expect(profile.rhythm, 'rhythm').toBe(c.expect.rhythm);
      expect(profile.multiplier, 'multiplier').toBe(c.expect.multiplier);
      expect(profile.pushHour, 'pushHour').toBe(c.expect.pushHour);
      expect(profile.computedAt).toBe(NOW.toISOString());
      const totals = scaledTotals(DEFAULT_MOMENTS_BUDGET, profile.multiplier);
      expect(totals.inAppPerWeek, 'inAppPerWeek').toBe(c.expect.inAppPerWeek);
      expect(totals.pushPerWeek, 'pushPerWeek').toBe(c.expect.pushPerWeek);
    });
  }

  it('is bounded 0.5..1.5 and the totals stay inside the ceilings 3/4 and floors 1/1 for any multiplier', () => {
    for (const c of cases.cases) {
      const { multiplier } = learnProfile({ entryTimes: c.entries.map((e) => new Date(e)), ledger: (c.ledger as CaseRow[]).map(toRow) }, NOW);
      expect(multiplier).toBeGreaterThanOrEqual(0.5);
      expect(multiplier).toBeLessThanOrEqual(1.5);
    }
    for (const m of [0.1, 0.5, 1, 1.5, 9]) {
      const t = scaledTotals(DEFAULT_MOMENTS_BUDGET, m);
      expect(t.inAppPerWeek).toBeGreaterThanOrEqual(1);
      expect(t.inAppPerWeek).toBeLessThanOrEqual(3);
      expect(t.pushPerWeek).toBeGreaterThanOrEqual(1);
      expect(t.pushPerWeek).toBeLessThanOrEqual(4);
    }
  });

  it('a total configured to 0 stays off whatever the multiplier', () => {
    expect(scaledTotals({ ...DEFAULT_MOMENTS_BUDGET, inAppPerWeek: 0, pushPerWeek: 0 }, 1.5)).toEqual({ inAppPerWeek: 0, pushPerWeek: 0 });
  });

  it('reads only account activity and the ledger: the same signals give the same profile whatever else is known about the person', () => {
    const signals = { entryTimes: cases.cases[2]!.entries.map((e) => new Date(e)), ledger: [] as LearnLedgerRow[] };
    expect(learnProfile(signals, NOW)).toEqual(learnProfile({ ...signals, ...({ analytics: 'declined' } as object) }, NOW));
  });
});

describe('rhythmAllows', () => {
  const tip = momentEntry('tip.scan')!;
  const service = momentEntry('notice.plan_limit')!;
  const at = (iso: string) => new Date(iso);

  it('a month-end batcher gets discovery moments in the last 5 days of the month only', () => {
    expect(rhythmAllows(tip, 'batcher', at('2026-12-05T10:00:00Z'))).toBe(false);
    expect(rhythmAllows(tip, 'batcher', at('2026-12-26T10:00:00Z'))).toBe(false);
    expect(rhythmAllows(tip, 'batcher', at('2026-12-27T10:00:00Z'))).toBe(true);
    expect(rhythmAllows(tip, 'batcher', at('2026-12-31T22:30:00Z'))).toBe(false); // already 1 January in Jerusalem
    expect(rhythmAllows(tip, 'batcher', at('2026-02-24T10:00:00Z'))).toBe(true); // February has 28 days: 24..28
    expect(rhythmAllows(tip, 'batcher', at('2026-02-23T10:00:00Z'))).toBe(false);
  });

  it('a daily logger, an unclear rhythm and no profile are never held back; service moments are not shaped', () => {
    for (const rhythm of ['daily', 'unclear', null] as const) expect(rhythmAllows(tip, rhythm, at('2026-12-05T10:00:00Z'))).toBe(true);
    expect(rhythmAllows(service, 'batcher', at('2026-12-05T10:00:00Z'))).toBe(true);
  });
});

describe('stored profile', () => {
  const profile: MomentProfile = { rhythm: 'daily', multiplier: 1.3, pushHour: 8, computedAt: NOW.toISOString() };

  it('off = multiplier 1, whatever is stored', () => {
    expect(multiplierOf(profile, false, NOW)).toBe(1);
    expect(multiplierOf(profile, true, NOW)).toBe(1.3);
  });

  it('no profile, a malformed one, or one older than the nightly run leaves behind reads as 1; out-of-range is clamped', () => {
    expect(multiplierOf(null, true, NOW)).toBe(1);
    expect(multiplierOf({ rhythm: 'weird', multiplier: 'x' }, true, NOW)).toBe(1);
    const old = new Date(NOW.getTime() + (PROFILE_MAX_AGE_DAYS + 1) * 86_400_000);
    expect(multiplierOf(profile, true, old)).toBe(1);
    expect(multiplierOf({ ...profile, multiplier: 9 }, true, NOW)).toBe(1.5);
    expect(multiplierOf({ ...profile, multiplier: 0.01 }, true, NOW)).toBe(0.5);
  });

  it('parseProfile accepts what learnProfile writes and nothing else', () => {
    expect(parseProfile(JSON.parse(JSON.stringify(profile)))).toEqual(profile);
    expect(parseProfile({ ...profile, pushHour: 24 })).toBeNull();
    expect(parseProfile({ ...profile, computedAt: 'nope' })).toBeNull();
    expect(parseProfile('x')).toBeNull();
    expect(parseProfile({ ...profile, pushHour: null })).toEqual({ ...profile, pushHour: null });
  });
});
