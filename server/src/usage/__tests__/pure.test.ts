import { describe, expect, it } from 'vitest';
import { limitsAt } from '../../billing/plan-limits.js';
import { capOf, hardCapOf, levelOf, meterView, stockLimitOf, usageView, weekCapOf } from '../caps.js';
import { assertDetail, DETAIL_VOCABULARY, doorOf, meterOf, USAGE_KINDS } from '../kinds.js';
import { documentCapOf } from '../issue-events.js';
import type { UsageStamp } from '../../repositories/ports.js';
import { lastMonths, resetsOn, usageMonthOf } from '../month.js';
import { BUCKET_UPPER_MS, bucketOf, p95Of } from '../route-buckets.js';
import { subjectKeyOf } from '../subject.js';

/** MUT-735 (ADR-281): the metering model's pure rules. */

describe('usageMonthOf: the Asia/Jerusalem calendar month', () => {
  it('turns over at Jerusalem midnight in winter (UTC+2)', () => {
    expect(usageMonthOf(new Date('2026-12-31T21:59:59Z'))).toBe('2026-12');
    expect(usageMonthOf(new Date('2026-12-31T22:00:00Z'))).toBe('2027-01');
  });

  it('turns over at Jerusalem midnight in summer (UTC+3)', () => {
    expect(usageMonthOf(new Date('2026-07-31T20:59:59Z'))).toBe('2026-07');
    expect(usageMonthOf(new Date('2026-07-31T21:00:00Z'))).toBe('2026-08');
  });

  it('does not depend on the server timezone', () => {
    const before = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      expect(usageMonthOf(new Date('2026-12-31T22:00:00Z'))).toBe('2027-01');
    } finally {
      process.env.TZ = before;
    }
  });

  it('resets on the first of the next month', () => {
    expect(resetsOn('2026-12')).toBe('2027-01-01');
    expect(resetsOn('2026-02')).toBe('2026-03-01');
  });

  it('lists the last n months, oldest first', () => {
    expect(lastMonths('2027-02', 4)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(lastMonths('2026-06', 1)).toEqual(['2026-06']);
  });
});

describe('kinds and meters', () => {
  it('meters every issued document type (Basel 2026-11-25: every type counts)', () => {
    expect(meterOf('DOCUMENT_ISSUED')).toBe('DOCUMENTS');
    for (const docType of ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT', 'PAYMENT_REQUEST']) {
      expect(() => assertDetail('DOCUMENT_ISSUED', docType)).not.toThrow();
      expect(meterOf('DOCUMENT_ISSUED', docType)).toBe('DOCUMENTS');
    }
  });

  it('MUT-1975 (D-B3): a quote is recorded with detail QUOTE and never metered, on any plan', () => {
    expect(() => assertDetail('DOCUMENT_ISSUED', 'QUOTE')).not.toThrow();
    expect(meterOf('DOCUMENT_ISSUED', 'QUOTE')).toBeNull();
    const stamp = { plan: 'starter' } as unknown as UsageStamp;
    expect(documentCapOf(stamp, { docType: 'QUOTE', appliesToDocumentId: null })).toBeNull();
    expect(documentCapOf(stamp, { docType: 'TAX_INVOICE', appliesToDocumentId: null })).toBe(3);
  });

  it('MUT-2143 (ADR-639, amended 2026-12-18): a delivery note counts toward the documents meter and cap like an invoice', () => {
    expect(() => assertDetail('DOCUMENT_ISSUED', 'DELIVERY_NOTE')).not.toThrow();
    expect(meterOf('DOCUMENT_ISSUED', 'DELIVERY_NOTE')).toBe('DOCUMENTS');
    const stamp = { plan: 'starter' } as unknown as UsageStamp;
    expect(documentCapOf(stamp, { docType: 'DELIVERY_NOTE', appliesToDocumentId: null })).toBe(3);
  });

  it('meters scans and (MUT-1013) AI reads, and nothing else', () => {
    expect(meterOf('SCAN')).toBe('SCANS');
    expect(meterOf('AI_READ')).toBe('AI_READS');
    expect(meterOf('EMAIL_RECEIPT')).toBe('EMAIL_RECEIPTS');
    // MUT-981: one client book an accountant's message reached.
    expect(meterOf('ACCOUNTANT_MESSAGE')).toBe('ACCT_MESSAGES');
    // MUT-1436: one document sent by SMS.
    expect(meterOf('DOCUMENT_SENT_SMS')).toBe('DOC_SMS');
    for (const kind of USAGE_KINDS.filter((k) => k !== 'DOCUMENT_ISSUED' && k !== 'SCAN' && k !== 'AI_READ' && k !== 'EMAIL_RECEIPT' && k !== 'ACCOUNTANT_MESSAGE' && k !== 'DOCUMENT_SENT_SMS')) expect(meterOf(kind)).toBeNull();
  });

  it('accepts only the closed detail vocabulary: no free text, no amounts, no names', () => {
    expect(() => assertDetail('SCAN', 'LIBRARY')).not.toThrow();
    expect(() => assertDetail('SCAN', 'EXPENSE')).not.toThrow();
    expect(() => assertDetail('SCAN', 'Cafe Aroma 42.50')).toThrow(/detail/);
    expect(() => assertDetail('DOCUMENT_ISSUED', 'tax invoice')).toThrow(/detail/);
    expect(() => assertDetail('ALLOCATION_REQUESTED', 'AUTOMATIC')).not.toThrow();
    // A kind with no vocabulary takes no detail at all.
    expect(() => assertDetail('PROFILE_CREATED', null)).not.toThrow();
    expect(() => assertDetail('PROFILE_CREATED', 'x')).toThrow(/detail/);
  });

  it('every vocabulary value is an upper-case code', () => {
    for (const values of Object.values(DETAIL_VOCABULARY)) for (const v of values ?? []) expect(v).toMatch(/^[A-Z][A-Z0-9_]*$/);
  });

  it('names the door from the principal', () => {
    expect(doorOf({ kind: 'session', sessionKind: 'cookie', delegated: false })).toBe('PORTAL');
    expect(doorOf({ kind: 'session', sessionKind: 'device', delegated: false })).toBe('PHONE');
    expect(doorOf({ kind: 'session', sessionKind: null, delegated: true })).toBe('MALAFAT');
    expect(doorOf({ kind: 'apiKey' })).toBe('MALAFAT');
    expect(doorOf({ kind: 'agent' })).toBe('MCP');
    expect(doorOf({ kind: 'operator' })).toBe('OPERATOR');
    expect(doorOf({ kind: 'job' })).toBe('JOB');
  });
});

describe('subjectKeyOf: who pays', () => {
  it('a business profile is its creator’s, whoever acts on it', () => {
    expect(subjectKeyOf({ id: 'o1', ownerUserId: 'u-creator', personalOwnerUserId: null })).toBe('user:u-creator');
  });
  it('a personal profile is its owner’s', () => {
    expect(subjectKeyOf({ id: 'o2', ownerUserId: null, personalOwnerUserId: 'u-me' })).toBe('user:u-me');
  });
  it('an operator-provisioned firm with no owner is the profile’s own', () => {
    expect(subjectKeyOf({ id: 'o3', ownerUserId: null, personalOwnerUserId: null })).toBe('org:o3');
  });
});

describe('caps', () => {
  it('reads the paid plans’ monthly limits from PLAN_LIMITS', () => {
    expect([capOf('solo', 'DOCUMENTS'), capOf('solo', 'SCANS')]).toEqual([50, 100]);
    expect([capOf('business', 'DOCUMENTS'), capOf('business', 'SCANS')]).toEqual([250, 500]);
    expect([capOf('firm', 'DOCUMENTS'), capOf('firm', 'SCANS')]).toEqual([1000, 2000]);
  });

  it('MUT-1722 (ADR-512 B7): a Malafat profile reads the Firm row on every meter (replaces Basel 2026-12-06’s Business row for emailed receipts)', () => {
    for (const meter of ['DOCUMENTS', 'SCANS', 'AI_READS', 'EMAIL_RECEIPTS', 'ACCT_MESSAGES', 'DOC_SMS'] as const) {
      expect(capOf('malafat', meter), meter).toBe(capOf('firm', meter));
      expect(capOf('malafat', meter), meter).not.toBeNull();
    }
    for (const plan of ['none', 'freelancer'] as const) expect(capOf(plan, 'EMAIL_RECEIPTS'), plan).toBeNull();
  });

  it('MUT-1722: enforced like Firm: AI reads, emailed receipts, accountant messages and SMS refuse at the cap; documents and scans count', () => {
    for (const meter of ['AI_READS', 'EMAIL_RECEIPTS', 'ACCT_MESSAGES', 'DOC_SMS'] as const) expect(hardCapOf('malafat', meter), meter).toBe(capOf('firm', meter));
    for (const meter of ['DOCUMENTS', 'SCANS'] as const) expect(hardCapOf('malafat', meter, { paidHardCaps: true, giftMeter: null, giftAvailable: false }), meter).toBe(hardCapOf('firm', meter, { paidHardCaps: true, giftMeter: null, giftAvailable: false }));
  });

  it('MUT-1722: a Malafat profile’s stock limits are Firm’s: members 5, co-owners 3', () => {
    for (const stock of ['businesses', 'partners', 'members', 'employees'] as const) expect(stockLimitOf('malafat', stock), stock).toBe(stockLimitOf('firm', stock));
  });

  it('has no cap for no plan or legacy Freelancer', () => {
    for (const plan of ['none', 'freelancer'] as const) expect(capOf(plan, 'DOCUMENTS')).toBeNull();
  });

  it('MUT-731: Starter’s caps are 3 documents and 12 scans, and only Starter’s are hard (passed to the counter)', () => {
    expect([capOf('starter', 'DOCUMENTS'), capOf('starter', 'SCANS')]).toEqual([3, 12]);
    expect([hardCapOf('starter', 'DOCUMENTS'), hardCapOf('starter', 'SCANS')]).toEqual([3, 12]);
    for (const plan of ['solo', 'business', 'firm', 'freelancer', 'malafat', 'none'] as const) expect(hardCapOf(plan, 'DOCUMENTS'), plan).toBeNull();
  });

  it('MUT-731 (Basel 2026-11-26): Starter’s 3 documents warn from the start; 12 scans at exactly 80% and 90%', () => {
    expect([0, 1, 2, 3].map((used) => levelOf(used, 3))).toEqual(['ok', 'near', 'nudge', 'at_cap']);
    expect([9, 10, 11, 12].map((used) => levelOf(used, 12))).toEqual(['ok', 'near', 'nudge', 'at_cap']);
  });

  it('levels: ok below 80%, near from 80%, nudge from 90%, at_cap at the limit', () => {
    expect(levelOf(39, 50)).toBe('ok');
    expect(levelOf(40, 50)).toBe('near');
    expect(levelOf(45, 50)).toBe('nudge');
    expect(levelOf(50, 50)).toBe('at_cap');
    expect(levelOf(51, 50)).toBe('at_cap');
    expect(levelOf(10_000, null)).toBe('ok');
    expect(levelOf(0, 0)).toBe('at_cap');
  });

  it('a meter view names the meter in lower case, with its limit and level', () => {
    expect(meterView('DOCUMENTS', 41, 'solo')).toEqual({ meter: 'documents', used: 41, limit: 50, level: 'near' });
    expect(meterView('SCANS', 7, 'malafat')).toEqual({ meter: 'scans', used: 7, limit: capOf('firm', 'SCANS'), level: 'ok' });
  });
});

describe('caps from a resolved table (MUT-950)', () => {
  const table = limitsAt(
    [
      { id: 'a', plan: 'solo', field: 'documentsPerMonth', value: 80, previousValue: 50, effectiveFrom: new Date(0), createdAt: new Date(0), createdBy: 'x', batchId: 'b', cancelledAt: null },
      { id: 'b', plan: 'starter', field: 'documentsPerMonth', value: 5, previousValue: 3, effectiveFrom: new Date(0), createdAt: new Date(0), createdBy: 'x', batchId: 'b', cancelledAt: null },
      { id: 'c', plan: 'business', field: 'partners', value: 4, previousValue: 2, effectiveFrom: new Date(0), createdAt: new Date(0), createdBy: 'x', batchId: 'b', cancelledAt: null },
    ],
    new Date(),
  );

  it('answers as before when no table is given, and from the table when one is', () => {
    expect(capOf('solo', 'DOCUMENTS')).toBe(50);
    expect(capOf('solo', 'DOCUMENTS', table)).toBe(80);
    expect(capOf('solo', 'SCANS', table)).toBe(100);
    expect(capOf('freelancer', 'DOCUMENTS', table)).toBeNull();
  });

  it('Starter’s hard cap follows the table (AC6)', () => {
    expect(hardCapOf('starter', 'DOCUMENTS', null, table)).toBe(5);
    expect(hardCapOf('starter', 'DOCUMENTS')).toBe(3);
  });

  it('a paid hard cap follows the table too', () => {
    expect(hardCapOf('solo', 'DOCUMENTS', { paidHardCaps: true, giftMeter: null, giftAvailable: false }, table)).toBe(80);
  });

  it('meter and stock limits and the usage view follow the table', () => {
    expect(meterView('DOCUMENTS', 70, 'solo', table)).toEqual({ meter: 'documents', used: 70, limit: 80, level: 'near' });
    expect(table.business.partners).toBe(4);
    // MUT-2634: a paid plan has no number of people, whatever its row says.
    for (const stock of ['partners', 'members'] as const) for (const plan of ['solo', 'business', 'firm', 'accountant', 'malafat'] as const) expect(stockLimitOf(plan, stock, table)).toBeNull();
    expect(stockLimitOf('starter', 'members', table)).toBe(0);
    const view = usageView({ month: '2026-11', resetsOn: '2026-12-01', plan: 'solo', counts: { DOCUMENTS: 60, SCANS: 0 }, businessesOwned: 1, limits: table });
    expect(view.meters[0]?.limit).toBe(80);
  });
});

describe('route buckets', () => {
  it('puts a duration in the first bucket whose upper bound holds it', () => {
    expect(BUCKET_UPPER_MS).toHaveLength(12);
    expect(bucketOf(0)).toBe(0);
    expect(bucketOf(5)).toBe(0);
    expect(bucketOf(5.0001)).toBe(1);
    expect(bucketOf(10_000)).toBe(10);
    expect(bucketOf(10_001)).toBe(11);
  });

  it('p95 is the upper bound of the bucket where the cumulative share crosses 95%', () => {
    const uniform = Array.from({ length: 12 }, () => 0);
    uniform[3] = 100; // all at ≤50 ms
    expect(p95Of(uniform)).toEqual({ p95Ms: 50, over: false });
    const skewed = Array.from({ length: 12 }, () => 0);
    skewed[0] = 94;
    skewed[7] = 6; // 94% ≤5 ms, then ≤1000 ms
    expect(p95Of(skewed)).toEqual({ p95Ms: 1000, over: false });
    const slow = Array.from({ length: 12 }, () => 0);
    slow[11] = 3;
    expect(p95Of(slow)).toEqual({ p95Ms: 10_000, over: true });
  });

  it('no requests: no p95', () => {
    expect(p95Of(Array.from({ length: 12 }, () => 0))).toBeNull();
  });
});

describe('retention (Basel 2026-11-25: events 13 months, counters 25, routes 90 days; MUT-1647: week counters 8 weeks)', () => {
  it('keeps this month and the 12 before it for events, 24 before it for counters, 90 days of routes', async () => {
    const { pruneCutoffs } = await import('../retention.js');
    // 22:30 UTC on 30 Nov is 1 Dec in Jerusalem.
    expect(pruneCutoffs(new Date('2026-11-30T22:30:00Z'))).toEqual({ today: '2026-12-01', eventsMonth: '2025-12', countersMonth: '2024-12', routesDay: '2026-09-03', weeksBefore: '2026-10-11' });
  });
});

describe('MUT-1647: weekCapOf, the weekly hard cap beside the monthly one', () => {
  it('is Starter 3 and each paid plan its own weekly value; Malafat reads Firm', () => {
    expect(weekCapOf('starter', 'AI_READS')).toBe(3);
    expect(weekCapOf('solo', 'AI_READS')).toBe(100);
    expect(weekCapOf('malafat', 'AI_READS')).toBe(weekCapOf('firm', 'AI_READS'));
    expect(weekCapOf('accountant', 'AI_READS')).toBe(2000);
  });

  it('is null with no plan row (none, legacy Freelancer) and for every meter without a weekly field', () => {
    expect(weekCapOf('none', 'AI_READS')).toBeNull();
    expect(weekCapOf('freelancer', 'AI_READS')).toBeNull();
    for (const meter of ['DOCUMENTS', 'SCANS', 'EMAIL_RECEIPTS', 'ACCT_MESSAGES', 'DOC_SMS'] as const) expect(weekCapOf('starter', meter)).toBeNull();
  });

  it('follows the operator table', () => {
    const table = limitsAt([], new Date('2026-12-14T00:00:00Z'));
    expect(weekCapOf('starter', 'AI_READS', { ...table, starter: { ...table.starter, aiReadsPerWeek: 5 } })).toBe(5);
  });

  it('Starter reads: a monthly cap of 18 beside the weekly 3, and the gift never lifts AI reads', () => {
    expect(hardCapOf('starter', 'AI_READS')).toBe(18);
    expect(hardCapOf('starter', 'AI_READS', { paidHardCaps: true, giftMeter: 'SCANS', giftAvailable: true })).toBe(18);
  });
});
