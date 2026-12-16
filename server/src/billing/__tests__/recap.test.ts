import { describe, expect, it } from 'vitest';
import { MANUAL_MINUTES, parseManualMinutes, RECAP_ROW_KEYS } from '../manual-minutes.js';
import type { PilotFacts, PilotGrantFact } from '../pilot.js';
import { NO_RECAP_COUNTS, pilotWindowOf, recapMonths, recapOf, starterDropsOf, type RecapCounts } from '../recap.js';
import { PLAN_LIMITS } from '../plans.js';

/**
 * MUT-1103 (epic MUT-1101, ADR-388): the recap's formula, the minutes file, the pilot window and Starter's drops.
 */
const counts = (over: Partial<RecapCounts>): RecapCounts => ({ ...NO_RECAP_COUNTS, ...over });
const WINDOW = { from: new Date('2026-11-29T10:00:00Z'), to: new Date('2027-02-27T10:00:00Z') };

describe('manual-minutes.json', () => {
  it('has a row for each of the eleven things, checked at load', () => {
    expect(RECAP_ROW_KEYS).toHaveLength(11);
    for (const key of RECAP_ROW_KEYS) {
      const row = MANUAL_MINUTES[key];
      expect(row.savedSeconds).toBeGreaterThan(0);
      expect(row.savedSeconds).toBeLessThanOrEqual(row.manualSeconds);
    }
  });

  it('refuses a missing row, an unknown row, and a saving above the manual time', () => {
    const rows = Object.fromEntries(RECAP_ROW_KEYS.map((k) => [k, { ...MANUAL_MINUTES[k] }]));
    expect(() => parseManualMinutes({ rows })).not.toThrow();
    const missing = Object.fromEntries(Object.entries(rows).filter(([k]) => k !== 'receipts'));
    expect(() => parseManualMinutes({ rows: missing })).toThrow();
    expect(() => parseManualMinutes({ rows: { ...rows, invented: { ...MANUAL_MINUTES.receipts } } })).toThrow();
    expect(() => parseManualMinutes({ rows: { ...rows, receipts: { ...MANUAL_MINUTES.receipts, savedSeconds: MANUAL_MINUTES.receipts.manualSeconds + 1 } } })).toThrow();
  });
});

describe('recapOf', () => {
  it('the ticket’s example: 60 receipts, 40 invoices with allocation numbers, 30 cash entries ≈ 12 hours', () => {
    const recap = recapOf(counts({ receipts: 60, documents: 40, allocation_api: 40, entries: 30 }), WINDOW, []);
    expect(recap.transactions).toBe(130);
    expect(recap.allocationNumbers).toBe(40);
    // 60×150 + 40×(510+360) + 30×60 = 9000 + 34800 + 1800 = 45600 s = 760 min.
    expect(recap.minutesSaved).toBe(760);
    expect(Math.floor(recap.minutesSaved / 60)).toBe(12);
  });

  it('transactions are rows 1, 5, 6, 8, 9; allocation numbers rows 3 and 4; the extras (2, 7) and 10, 11 add time only', () => {
    const recap = recapOf(counts({ receipts: 1, ai_reads: 5, documents: 1, entries: 1, quick_capture: 7, payment_matches: 1, conversions: 1, statements_read: 3, links_sent: 4, allocation_api: 2, supplier_allocation: 3 }), WINDOW, []);
    expect(recap.transactions).toBe(5);
    expect(recap.allocationNumbers).toBe(5);
    expect(recap.rows.map((r) => r.key)).toEqual([...RECAP_ROW_KEYS]);
  });

  it('rounds down to whole minutes and says nothing for nothing', () => {
    // 1 receipt = 150 s = 2.5 minutes → 2.
    expect(recapOf(counts({ receipts: 1 }), WINDOW, []).minutesSaved).toBe(2);
    expect(recapOf(NO_RECAP_COUNTS, WINDOW, [])).toMatchObject({ minutesSaved: 0, transactions: 0, allocationNumbers: 0 });
  });

  it('a different minutes table gives a different estimate (no app release)', () => {
    const rows = Object.fromEntries(RECAP_ROW_KEYS.map((k) => [k, { ...MANUAL_MINUTES[k] }]));
    const halved = parseManualMinutes({ rows: { ...rows, documents: { ...MANUAL_MINUTES.documents, savedSeconds: 255 } } });
    const c = counts({ documents: 10 });
    expect(recapOf(c, WINDOW, [], MANUAL_MINUTES).minutesSaved).toBe(85);
    expect(recapOf(c, WINDOW, [], halved).minutesSaved).toBe(42);
  });
});

describe('pilotWindowOf', () => {
  const grant = (over: Partial<PilotGrantFact> = {}): PilotGrantFact => ({
    userId: 'u1', organizationId: null, tier: 'BUSINESS', expiresAt: new Date('2027-01-28T21:59:59Z'), revokedAt: null, cohort: 'dec-2026', referredByUserId: null, createdAt: new Date('2026-11-29T10:00:00Z'), ...over,
  });
  const facts = (grants: PilotGrantFact[], sources: PilotFacts['sources'] = ['OPERATOR']): PilotFacts => ({ userId: 'u1', grants, subscriptions: [], sources });

  it('a running pilot: from its first grant to now', () => {
    const now = new Date('2027-01-10T08:00:00Z');
    expect(pilotWindowOf(facts([grant()]), now)).toEqual({ cohort: 'dec-2026', from: new Date('2026-11-29T10:00:00Z'), to: now });
  });

  it('an extension keeps the first grant’s start', () => {
    const now = new Date('2027-01-10T08:00:00Z');
    const old = grant({ revokedAt: new Date('2027-01-05T00:00:00Z') });
    const extension = grant({ createdAt: new Date('2027-01-05T00:00:00Z'), expiresAt: new Date('2027-02-28T21:59:59Z') });
    expect(pilotWindowOf(facts([old, extension]), now)?.from).toEqual(new Date('2026-11-29T10:00:00Z'));
  });

  it('an ended pilot, in the grace or after: to is its end, never later', () => {
    const now = new Date('2027-02-01T08:00:00Z');
    expect(pilotWindowOf(facts([grant()], ['STARTER']), now)).toMatchObject({ to: new Date('2027-01-28T21:59:59Z') });
  });

  it('a revoke ends the window at the revoke; nothing after 30 days; nobody else’s grant', () => {
    const revoked = grant({ revokedAt: new Date('2026-12-20T10:00:00Z') });
    expect(pilotWindowOf(facts([revoked], ['STARTER']), new Date('2027-01-01T00:00:00Z'))?.to).toEqual(new Date('2026-12-20T10:00:00Z'));
    expect(pilotWindowOf(facts([grant()], ['STARTER']), new Date('2027-03-15T00:00:00Z'))).toBeNull();
    expect(pilotWindowOf(facts([grant({ userId: 'someone-else' })]), new Date('2027-01-10T00:00:00Z'))).toBeNull();
  });
});

describe('starterDropsOf (limits from the plan-limits store, here Starter’s defaults)', () => {
  const base = { months: [{ documents: 0, scans: 0, aiReads: 0 }], businesses: 1, partners: 0, allocationApi: 0, starter: PLAN_LIMITS.starter, starterTaxAuthority: false };

  it('lists nothing for a tester who stayed within Starter', () => {
    expect(starterDropsOf({ ...base, months: [{ documents: 3, scans: 12, aiReads: 0 }] })).toEqual([]);
  });

  it('lists only what was used beyond a limit, the busiest month for the meters', () => {
    const drops = starterDropsOf({
      ...base,
      months: [{ documents: 2, scans: 40, aiReads: 0 }, { documents: 9, scans: 5, aiReads: 25 }],
      businesses: 2,
      partners: 1,
      allocationApi: 4,
    });
    expect(drops).toEqual([
      { key: 'businesses', used: 2, starterCap: 1 },
      { key: 'partners', used: 1, starterCap: 0 },
      { key: 'documents', used: 9, starterCap: 3 },
      { key: 'scans', used: 40, starterCap: 12 },
      { key: 'ai_reads', used: 25, starterCap: 18 },
      { key: 'allocation_api', used: 4, starterCap: 0 },
    ]);
  });

  it('follows the stored limits, not constants, and a Starter with the Tax Authority drops no allocation', () => {
    expect(starterDropsOf({ ...base, months: [{ documents: 3, scans: 0, aiReads: 0 }], starter: { ...PLAN_LIMITS.starter, documentsPerMonth: 2 } })).toEqual([{ key: 'documents', used: 3, starterCap: 2 }]);
    expect(starterDropsOf({ ...base, allocationApi: 4, starterTaxAuthority: true })).toEqual([]);
  });
});

describe('recapMonths', () => {
  it('the Jerusalem months a window touches, oldest first', () => {
    expect(recapMonths(new Date('2026-11-29T10:00:00Z'), new Date('2027-01-28T10:00:00Z'))).toEqual(['2026-11', '2026-12', '2027-01']);
    // 31 Dec 23:30 UTC is already January in Jerusalem.
    expect(recapMonths(new Date('2026-12-31T23:30:00Z'), new Date('2027-01-02T00:00:00Z'))).toEqual(['2027-01']);
  });
});
