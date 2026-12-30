import { getLocale } from '../i18n/core';
import type { Language } from '../i18n/types';

/**
 * MUT-365: the plans and their prices as the website and the portal's /signup picker show them, read from the public
 * `GET /v1/plans` (the Stripe catalog, before VAT). No amount lives in page code, and the page never adds VAT: Stripe
 * Checkout does (Basel, 2026-12-07). Shared by the website and the portal, so it imports neither.
 */

export type PlanCurrency = 'ILS' | 'USD';
export type PlanPeriod = 'month' | 'year';
export type PublicPlanName = 'starter' | 'solo' | 'business' | 'firm';
export type PaidPlanName = Exclude<PublicPlanName, 'starter'>;

export interface PricePair {
  month: number;
  year: number;
}

export interface PlanLaunch {
  id: string;
  percentOff: number;
  endsAt: string;
  firstYear: Record<PlanCurrency, number>;
}

export interface PlanLimitsShown {
  businesses: number;
  partners: number;
  members: number;
  documentsPerMonth: number;
  scansPerMonth: number;
  aiReadsPerMonth: number;
  emailReceiptsPerMonth: number;
  accountantMessagesPerMonth: number;
}

export interface PublicPlan {
  plan: PublicPlanName;
  limits: PlanLimitsShown;
  /** Null for Starter only: `fetchPlans` gives null for the whole list when a paid plan lacks a price. */
  prices: Record<PlanCurrency, PricePair> | null;
  launch: PlanLaunch | null;
}

export interface Saving {
  /** Twelve monthly payments, minor units. */
  full: number;
  /** What the year costs instead. */
  price: number;
  /** Rounded down, so the page never claims more than the real saving. */
  percent: number;
}

/** The paid plan: the one sold, per business (MUT-2630). */
export const PAID_PLAN: PaidPlanName = 'solo';
/** MUT-2630: what a person can start on: free Starter and the one per-business plan. */
const PLAN_ORDER: readonly PublicPlanName[] = ['starter', 'solo'];
const MONTHS_IN_YEAR = 12;
export const PLANS_TIMEOUT_MS = 3000;
/** Only Israel's own zone opens in shekels; everyone else (Hebron and Gaza too, ADR-288 d4) in dollars. */
const SHEKEL_TIME_ZONE = 'Asia/Jerusalem';

function savingAgainstTwelveMonths(month: number, price: number): Saving | null {
  const full = month * MONTHS_IN_YEAR;
  if (full <= 0 || price >= full) return null;
  return { full, price, percent: Math.floor(((full - price) * 100) / full) };
}

/** The yearly price against twelve monthly payments; null when the year saves nothing. */
export function yearlySaving(pair: PricePair): Saving | null {
  return savingAgainstTwelveMonths(pair.month, pair.year);
}

/** The launch offer's first year against twelve monthly payments. */
export function launchSaving(pair: PricePair, firstYear: number): Saving | null {
  return savingAgainstTwelveMonths(pair.month, firstYear);
}

/** The currency the prices open in, from the visitor's time zone (nothing leaves the browser to decide it). */
export function firstCurrency(timeZone: string): PlanCurrency {
  return timeZone === SHEKEL_TIME_ZONE ? 'ILS' : 'USD';
}

export function visitorTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    return '';
  }
}

/** A plan price: Latin digits (the site's numerals), no ".00" on a whole amount. */
export function formatPlanPrice(minor: number, currency: PlanCurrency, language: Language): string {
  const whole = minor % 100 === 0;
  return new Intl.NumberFormat(getLocale(language), { style: 'currency', currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(minor / 100);
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

function pairOf(raw: unknown): PricePair | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { month, year } = raw as Record<string, unknown>;
  return isCount(month) && isCount(year) ? { month, year } : null;
}

function pricesOf(raw: unknown): Record<PlanCurrency, PricePair> | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const ILS = pairOf((raw as Record<string, unknown>)['ILS']);
  const USD = pairOf((raw as Record<string, unknown>)['USD']);
  return ILS && USD ? { ILS, USD } : null;
}

function launchOf(raw: unknown): PlanLaunch | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, percentOff, endsAt, firstYear } = raw as Record<string, unknown>;
  if (typeof id !== 'string' || typeof percentOff !== 'number' || typeof endsAt !== 'string' || Number.isNaN(Date.parse(endsAt))) return null;
  const first = (typeof firstYear === 'object' && firstYear !== null ? firstYear : {}) as Record<string, unknown>;
  const ILS = first['ILS'];
  const USD = first['USD'];
  return isCount(ILS) && isCount(USD) ? { id, percentOff, endsAt, firstYear: { ILS, USD } } : null;
}

function limitsOf(raw: unknown): PlanLimitsShown | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const l = raw as Record<string, unknown>;
  const fields = ['businesses', 'partners', 'documentsPerMonth', 'scansPerMonth'] as const;
  if (!fields.every((f) => isCount(l[f]))) return null;
  const optional = (field: string) => (isCount(l[field]) ? l[field] : 0);
  return {
    businesses: l['businesses'] as number,
    partners: l['partners'] as number,
    members: optional('members'),
    documentsPerMonth: l['documentsPerMonth'] as number,
    scansPerMonth: l['scansPerMonth'] as number,
    aiReadsPerMonth: optional('aiReadsPerMonth'),
    emailReceiptsPerMonth: optional('emailReceiptsPerMonth'),
    accountantMessagesPerMonth: optional('accountantMessagesPerMonth'),
  };
}

function planListOf(body: unknown): PublicPlan[] | null {
  const raw = (body as { plans?: unknown } | null)?.plans;
  if (!Array.isArray(raw)) return null;
  const plans: PublicPlan[] = [];
  for (const name of PLAN_ORDER) {
    const item = raw.find((p: unknown) => (p as { plan?: unknown } | null)?.plan === name) as Record<string, unknown> | undefined;
    const limits = item ? limitsOf(item['limits']) : null;
    if (!item || !limits) return null;
    const prices = name === 'starter' ? null : pricesOf(item['prices']);
    // A grid with one plan unpriced would mislead: no prices at all instead.
    if (name !== 'starter' && !prices) return null;
    plans.push({ plan: name, limits, prices, launch: name === 'starter' ? null : launchOf(item['launch']) });
  }
  return plans;
}

/**
 * The four plans with their prices, or null (the page then shows no prices). A CORS-simple GET with no credentials,
 * like `fetchDoors`: the server answers `Access-Control-Allow-Origin: *`.
 */
export async function fetchPlans(apiUrl: string, fetchFn: FetchLike = fetch): Promise<PublicPlan[] | null> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PLANS_TIMEOUT_MS);
  try {
    const res = await fetchFn(`${apiUrl}/v1/plans`, { credentials: 'omit', signal: abort.signal });
    if (!res.ok) return null;
    return planListOf(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
