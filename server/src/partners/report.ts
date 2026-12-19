import { createHmac } from 'node:crypto';
import { guardFormula } from '../period-pack/index.js';
import type { CurrencyAmount, PaymentFacts, ReferralFact, ReferralFlags, ReferralSource } from '../repositories/ports.js';

/**
 * MUT-581 (epic MUT-579, ADR-375): the partner funnel, derived from billing truth at read time. Nothing here is stored:
 * the store hands over facts per person (`partners.reportFacts`), and these pure functions turn them into milestones,
 * per-partner rows, the totals and the organic baseline.
 *
 * Milestones of one person (from their first paid invoice with money in it):
 *   first and second payment; retained N days (30, 60, 90) = not churned before first payment + N days, known only once
 *   that day has come (null before); churned = once paid, with no subscription active or trialing now (the date is
 *   when the last one ended); refunded = any refund on a paid invoice.
 * Row columns: signed up (every non-VOID referral), Starter (never paid, no subscription now), in trial, paying now,
 * ever paid, paid twice, retained 30/60/90, churned, refunded, revenue per currency (never summed across currencies),
 * conversion % (ever paid / signed up), earned (paid twice and retained 60 days: Basel's "Earned", no amounts), the
 * flags, and counts by source and status. VOID referrals are counted apart (`void`) and nowhere else.
 */
export const RETENTION_DAYS = [30, 60, 90] as const;
const DAY_MS = 86_400_000;

export interface Milestones {
  firstPaidAt: Date | null;
  secondPaidAt: Date | null;
  retained: Record<(typeof RETENTION_DAYS)[number], boolean | null>;
  churnedAt: Date | null;
  refunded: boolean;
}

export function churnedAtOf(f: PaymentFacts): Date | null {
  if (!f.firstPaidAt || f.activeSubscription || f.trialing) return null;
  // Paid once with no subscription left: churned when the last one ended (a one-off payment, when it was paid).
  return f.lastEndedAt ?? f.firstPaidAt;
}

export function milestonesOf(f: PaymentFacts, now: Date): Milestones {
  const churnedAt = churnedAtOf(f);
  const retainedFor = (days: number): boolean | null => {
    if (!f.firstPaidAt) return false;
    const due = new Date(f.firstPaidAt.getTime() + days * DAY_MS);
    if (churnedAt !== null && churnedAt < due) return false;
    return now >= due ? true : null;
  };
  return {
    firstPaidAt: f.firstPaidAt,
    secondPaidAt: f.secondPaidAt,
    retained: { 30: retainedFor(30), 60: retainedFor(60), 90: retainedFor(90) },
    churnedAt,
    refunded: f.refunded,
  };
}

export interface FunnelRow {
  signedUp: number;
  starter: number;
  inTrial: number;
  payingNow: number;
  everPaid: number;
  paidTwice: number;
  retained30: number;
  retained60: number;
  retained90: number;
  churned: number;
  refunded: number;
  revenue: CurrencyAmount[];
  /** Ever paid over signed up, a percentage to one decimal; null with nobody signed up. */
  conversionPct: number | null;
  earned: number;
}

export interface PartnerFunnelRow extends FunnelRow {
  partnerUserId: string | null;
  partnerKey: string;
  void: number;
  expired: number;
  bySource: Record<ReferralSource, number>;
  flags: Record<keyof ReferralFlags, number>;
}

function addRevenue(into: Map<string, number>, revenue: readonly CurrencyAmount[]): void {
  for (const { currency, amount } of revenue) into.set(currency, (into.get(currency) ?? 0) + amount);
}

const sortedRevenue = (totals: Map<string, number>): CurrencyAmount[] => [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amount]) => ({ currency, amount }));

/** The funnel over a set of people (a partner's non-VOID referrals, everyone's, or the organic baseline). */
export function funnelOf(people: readonly PaymentFacts[], now: Date): FunnelRow {
  const revenue = new Map<string, number>();
  const row: FunnelRow = { signedUp: people.length, starter: 0, inTrial: 0, payingNow: 0, everPaid: 0, paidTwice: 0, retained30: 0, retained60: 0, retained90: 0, churned: 0, refunded: 0, revenue: [], conversionPct: null, earned: 0 };
  for (const f of people) {
    const m = milestonesOf(f, now);
    if (!f.firstPaidAt && !f.activeSubscription && !f.trialing) row.starter += 1;
    if (f.trialing && !f.activeSubscription) row.inTrial += 1;
    if (f.activeSubscription) row.payingNow += 1;
    if (f.firstPaidAt) row.everPaid += 1;
    if (f.payments >= 2) row.paidTwice += 1;
    if (m.retained[30]) row.retained30 += 1;
    if (m.retained[60]) row.retained60 += 1;
    if (m.retained[90]) row.retained90 += 1;
    if (m.churnedAt) row.churned += 1;
    if (m.refunded) row.refunded += 1;
    if (f.payments >= 2 && m.retained[60]) row.earned += 1;
    addRevenue(revenue, f.revenue);
  }
  row.revenue = sortedRevenue(revenue);
  row.conversionPct = row.signedUp > 0 ? Math.round((row.everPaid / row.signedUp) * 1000) / 10 : null;
  return row;
}

const NO_SOURCES = (): Record<ReferralSource, number> => ({ PARTNER_LINK: 0, PROVISIONED: 0, PILOT: 0, OPERATOR: 0 });
const NO_FLAGS = (): Record<keyof ReferralFlags, number> => ({ sameCard: 0, memberOverlap: 0, burst: 0, partnerPays: 0 });

/** One row per partner (by key, so a deleted partner's row stays), most signed up first. */
export function partnerRowsOf(referrals: readonly ReferralFact[], now: Date): PartnerFunnelRow[] {
  const byKey = new Map<string, ReferralFact[]>();
  for (const r of referrals) byKey.set(r.partnerKey, [...(byKey.get(r.partnerKey) ?? []), r]);
  return [...byKey.values()]
    .map((rows) => {
      const counted = rows.filter((r) => r.status !== 'VOID');
      const bySource = NO_SOURCES();
      const flags = NO_FLAGS();
      for (const r of counted) {
        bySource[r.source] += 1;
        for (const flag of Object.keys(flags) as (keyof ReferralFlags)[]) if (r.flags[flag]) flags[flag] += 1;
      }
      return {
        ...funnelOf(counted, now),
        partnerUserId: rows.find((r) => r.partnerUserId !== null)?.partnerUserId ?? null,
        partnerKey: rows[0]!.partnerKey,
        void: rows.length - counted.length,
        expired: counted.filter((r) => r.status === 'EXPIRED').length,
        bySource,
        flags,
      };
    })
    .sort((a, b) => b.signedUp - a.signedUp || a.partnerKey.localeCompare(b.partnerKey));
}

/** MUT-1020: the referrals of one source, or all of them when none is named. */
export function referralsOfSource<T extends { source: ReferralSource }>(referrals: readonly T[], source?: ReferralSource): readonly T[] {
  return source ? referrals.filter((r) => r.source === source) : referrals;
}

/** The report: per-partner rows, the totals over every partner, and the organic baseline (never filtered by source). */
export function partnerReportOf(facts: { referrals: readonly ReferralFact[]; organic: readonly PaymentFacts[] }, now: Date, source?: ReferralSource) {
  const referrals = referralsOfSource(facts.referrals, source);
  const partners = partnerRowsOf(referrals, now);
  const counted = referrals.filter((r) => r.status !== 'VOID');
  return {
    partners,
    totals: { ...funnelOf(counted, now), void: referrals.length - counted.length, expired: counted.filter((r) => r.status === 'EXPIRED').length },
    organic: funnelOf(facts.organic, now),
  };
}

/** A client's id in the report and the export: an HMAC of their user id under the server's pepper; never the id itself. */
export function anonymousClientIdOf(pepper: string, userId: string): string {
  return createHmac('sha256', pepper).update(`partner-export:${userId}`).digest('hex').slice(0, 16);
}

const iso = (d: Date | null) => (d ? d.toISOString() : '');
// MUT-2244: the formula guard of the period pack's CSV, before the quoting.
const csvCell = (raw: string) => {
  const value = guardFormula(raw);
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
};

export const REFERRAL_CSV_COLUMNS = [
  'partner_user_id',
  'client_id',
  'source',
  'status',
  'void_reason',
  'signed_up_at',
  'first_paid_at',
  'second_paid_at',
  'retained_30',
  'retained_60',
  'retained_90',
  'churned_at',
  'refunded',
  'revenue',
  'flag_same_card',
  'flag_member_overlap',
  'flag_burst',
  'flag_partner_pays',
] as const;

/**
 * The export: one row per referral, UTF-8 with a BOM (Excel opens Arabic right), no name and no address. Revenue is
 * "ILS 3900; USD 1200" in minor units.
 */
export function referralsCsv(referrals: readonly ReferralFact[], now: Date, pepper: string): string {
  const yesNo = (value: boolean | null) => (value === null ? '' : value ? 'yes' : 'no');
  const lines = referrals.map((r) => {
    const m = milestonesOf(r, now);
    return [
      r.partnerUserId ?? '',
      anonymousClientIdOf(pepper, r.userId),
      r.source,
      r.status,
      r.voidReason ?? '',
      iso(r.startedAt),
      iso(m.firstPaidAt),
      iso(m.secondPaidAt),
      yesNo(m.retained[30]),
      yesNo(m.retained[60]),
      yesNo(m.retained[90]),
      iso(m.churnedAt),
      yesNo(m.refunded),
      r.revenue.map((c) => `${c.currency} ${c.amount}`).join('; '),
      yesNo(r.flags.sameCard),
      yesNo(r.flags.memberOverlap),
      yesNo(r.flags.burst),
      yesNo(r.flags.partnerPays),
    ]
      .map(csvCell)
      .join(',');
  });
  return `\uFEFF${[REFERRAL_CSV_COLUMNS.join(','), ...lines].join('\r\n')}\r\n`;
}
