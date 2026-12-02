import { describe, expect, it } from 'vitest';
import type { PaymentFacts, ReferralFact } from '../../repositories/ports.js';
import { netRevenueOf, paymentFactsOf } from '../facts.js';
import { anonymousClientIdOf, funnelOf, milestonesOf, partnerReportOf, referralsOfSource, REFERRAL_CSV_COLUMNS, referralsCsv } from '../report.js';

/** MUT-581 (ADR-375, AC5/AC7/AC9): milestones on a fake clock, the funnel rows, the organic row and the CSV. */
const DAY = 86_400_000;
const T0 = new Date('2026-06-01T00:00:00Z');
const day = (n: number) => new Date(T0.getTime() + n * DAY);

const facts = (over: Partial<PaymentFacts> = {}): PaymentFacts => ({
  userId: 'u',
  startedAt: T0,
  firstPaidAt: null,
  secondPaidAt: null,
  payments: 0,
  revenue: [],
  refunded: false,
  activeSubscription: false,
  trialing: false,
  lastEndedAt: null,
  ...over,
});
const referral = (over: Partial<ReferralFact> = {}): ReferralFact => ({
  ...facts(),
  referralId: 'r',
  partnerUserId: 'p1',
  partnerKey: 'k1',
  source: 'PARTNER_LINK',
  status: 'SIGNED_UP',
  voidReason: null,
  flags: { sameCard: false, memberOverlap: false, burst: false, partnerPays: false },
  ...over,
});

describe('MUT-581 milestones (AC9)', () => {
  it('first and second payment, and retention known only once its day has come', () => {
    const paying = facts({ firstPaidAt: day(1), secondPaidAt: day(31), payments: 2, activeSubscription: true });
    expect(milestonesOf(paying, day(20)).retained).toEqual({ 30: null, 60: null, 90: null });
    expect(milestonesOf(paying, day(31)).retained).toEqual({ 30: true, 60: null, 90: null });
    expect(milestonesOf(paying, day(91)).retained).toEqual({ 30: true, 60: true, 90: true });
    expect(milestonesOf(paying, day(91))).toMatchObject({ firstPaidAt: day(1), secondPaidAt: day(31), churnedAt: null });
  });

  it('churn: once paid, no subscription active or trialing; dated when the last ended; retention stops there', () => {
    const churned = facts({ firstPaidAt: day(1), payments: 1, lastEndedAt: day(45) });
    expect(milestonesOf(churned, day(100))).toMatchObject({ churnedAt: day(45), retained: { 30: true, 60: false, 90: false } });
    expect(milestonesOf(facts({ firstPaidAt: day(1), payments: 1 }), day(10)).churnedAt).toEqual(day(1));
    expect(milestonesOf(facts(), day(100))).toMatchObject({ churnedAt: null, retained: { 30: false, 60: false, 90: false } });
  });

  it('refunded, and revenue net of tax and of the refund’s net share, per currency', () => {
    expect(netRevenueOf({ amountNet: 3900, tax: 702, refundedAmount: 0 })).toBe(3900);
    expect(netRevenueOf({ amountNet: 3900, tax: 702, refundedAmount: 4602 })).toBe(0);
    expect(netRevenueOf({ amountNet: 3900, tax: 702, refundedAmount: 2301 })).toBe(1950);
    const f = paymentFactsOf('u', T0, [
      { id: '1', provider: 'stripe', providerInvoiceId: 'a', userId: 'u', subscriptionId: null, amountNet: 3900, tax: 702, currency: 'ILS', interval: 'month', paidAt: day(1), refundedAmount: 0, disputedAt: null, payerCustomerId: null, cardFingerprint: null, providerChargeId: null, providerPaymentIntentId: null },
      { id: '2', provider: 'stripe', providerInvoiceId: 'b', userId: 'u', subscriptionId: null, amountNet: 1200, tax: 0, currency: 'USD', interval: 'month', paidAt: day(31), refundedAmount: 600, disputedAt: null, payerCustomerId: null, cardFingerprint: null, providerChargeId: null, providerPaymentIntentId: null },
    ], [{ status: 'active', endedAt: null }]);
    expect(f).toMatchObject({ firstPaidAt: day(1), secondPaidAt: day(31), payments: 2, refunded: true, activeSubscription: true, revenue: [{ currency: 'ILS', amount: 3900 }, { currency: 'USD', amount: 600 }] });
  });
});

describe('MUT-581 the funnel (AC5)', () => {
  it('counts each column once per person; conversion is ever paid over signed up; earned = paid twice and retained 60', () => {
    const now = day(120);
    const row = funnelOf([
      facts(),
      facts({ trialing: true }),
      facts({ firstPaidAt: day(1), secondPaidAt: day(31), payments: 2, activeSubscription: true, revenue: [{ currency: 'ILS', amount: 7800 }] }),
      facts({ firstPaidAt: day(2), payments: 1, lastEndedAt: day(20), refunded: true, revenue: [{ currency: 'ILS', amount: 100 }, { currency: 'USD', amount: 1200 }] }),
    ], now);
    expect(row).toEqual({
      signedUp: 4, starter: 1, inTrial: 1, payingNow: 1, everPaid: 2, paidTwice: 1, retained30: 1, retained60: 1, retained90: 1, churned: 1, refunded: 1,
      revenue: [{ currency: 'ILS', amount: 7900 }, { currency: 'USD', amount: 1200 }], conversionPct: 50, earned: 1,
    });
    expect(funnelOf([], now).conversionPct).toBeNull();
  });

  it('per partner: VOID apart, by source, flags counted, a deleted partner kept by key; totals and organic', () => {
    const report = partnerReportOf({
      referrals: [
        referral({ userId: 'a', source: 'PARTNER_LINK' }),
        referral({ userId: 'b', source: 'PROVISIONED', flags: { sameCard: true, memberOverlap: false, burst: false, partnerPays: true } }),
        referral({ userId: 'c', status: 'VOID', voidReason: 'COLLEAGUE' }),
        referral({ userId: 'd', partnerUserId: null, partnerKey: 'k2', source: 'PILOT', status: 'EXPIRED' }),
      ],
      organic: [facts({ userId: 'o1' }), facts({ userId: 'o2', firstPaidAt: day(3), payments: 1, activeSubscription: true })],
    }, day(10));
    expect(report.partners).toHaveLength(2);
    expect(report.partners[0]).toMatchObject({ partnerKey: 'k1', partnerUserId: 'p1', signedUp: 2, void: 1, bySource: { PARTNER_LINK: 1, PROVISIONED: 1, PILOT: 0, OPERATOR: 0 }, flags: { sameCard: 1, partnerPays: 1, memberOverlap: 0, burst: 0 } });
    expect(report.partners[1]).toMatchObject({ partnerKey: 'k2', partnerUserId: null, signedUp: 1, expired: 1, bySource: { PILOT: 1 } });
    expect(report.totals).toMatchObject({ signedUp: 3, void: 1, expired: 1 });
    expect(report.organic).toMatchObject({ signedUp: 2, everPaid: 1, payingNow: 1, conversionPct: 50 });
  });
});

describe('MUT-1020 the source filter', () => {
  const referrals = [
    referral({ userId: 'a', source: 'PARTNER_LINK' }),
    referral({ userId: 'b', source: 'PROVISIONED' }),
    referral({ userId: 'c', source: 'PILOT', partnerKey: 'k2', partnerUserId: 'p2' }),
  ];
  const organic = [facts({ userId: 'o1' })];

  it('counts only that source in the rows and the totals, and leaves the organic baseline alone', () => {
    const report = partnerReportOf({ referrals, organic }, day(10), 'PROVISIONED');
    expect(report.partners).toHaveLength(1);
    expect(report.partners[0]).toMatchObject({ signedUp: 1, bySource: { PROVISIONED: 1, PARTNER_LINK: 0, PILOT: 0, OPERATOR: 0 } });
    expect(report.totals.signedUp).toBe(1);
    expect(report.organic.signedUp).toBe(1);
  });

  it('no source means every source', () => {
    expect(partnerReportOf({ referrals, organic }, day(10)).totals.signedUp).toBe(3);
    expect(referralsOfSource(referrals, 'PILOT')).toHaveLength(1);
  });
});

describe('MUT-581 the CSV (AC7)', () => {
  it('has no name or address column, an anonymous client id, a BOM and one row per referral', () => {
    const csv = referralsCsv([referral({ userId: '11111111-1111-4111-8111-111111111111', revenue: [{ currency: 'ILS', amount: 3900 }], firstPaidAt: day(1), payments: 1, activeSubscription: true })], day(40), 'pepper');
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const [header, row] = csv.slice(1).trim().split('\r\n');
    expect(header!.split(',')).toEqual([...REFERRAL_CSV_COLUMNS]);
    for (const column of REFERRAL_CSV_COLUMNS) expect(column).not.toMatch(/name|email|address/);
    expect(row).toContain(anonymousClientIdOf('pepper', '11111111-1111-4111-8111-111111111111'));
    expect(row).not.toContain('11111111-1111-4111-8111-111111111111');
    expect(row).toContain('ILS 3900');
    expect(anonymousClientIdOf('pepper', 'x')).not.toBe(anonymousClientIdOf('other', 'x'));
  });
});
