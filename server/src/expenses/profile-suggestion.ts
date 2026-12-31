import { vendorNameKey } from '../vendors/keys.js';

/**
 * Which profile a person would file a payment in. `pickProfile` (MUT-2768, ADR-825) is the rule of the statements' rows
 * and the MCP `suggest_profiles` tool; `suggestProfileForVendor` (MUT-1390) is the inbox's. No LLM, no scoring.
 */
export interface VendorFilingFact {
  profileId: string;
  vendorKey: string;
}

/** The comparison key for a typed vendor (vendors/keys.ts); '' when nothing usable was typed. */
export function vendorKeyOf(vendor: string | null | undefined): string {
  return vendor ? vendorNameKey(vendor) : '';
}

/**
 * Suggest profile P when this vendor was filed by this person only in P. Filed in two or more profiles, or never,
 * or no vendor: no suggestion. `filings` are the person's own filings (the store port narrows them to the person).
 */
export function suggestProfileForVendor(filings: readonly VendorFilingFact[], vendorKey: string): string | null {
  if (!vendorKey) return null;
  const profiles = new Set(filings.filter((f) => f.vendorKey === vendorKey).map((f) => f.profileId));
  return profiles.size === 1 ? [...profiles][0]! : null;
}

const SUGGEST_HISTORY_MONTHS = 24;

/** The first day of the vendor history window: 24 months before today (the MCP tool and the statements use the same). */
export function suggestHistoryStart(now: Date): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - SUGGEST_HISTORY_MONTHS, now.getUTCDate()));
  return d.toISOString().slice(0, 10);
}

/** MUT-2768: one of the person's earlier expenses, its vendor read into keys. */
export interface VendorCharge {
  profileId: string;
  /** The keys its vendor text and its linked vendor's name read as. */
  vendorKeys: readonly string[];
  date: string;
  amountMinor: bigint;
  currency: string;
  categoryId: string | null;
  /** The last four digits of the card that paid it. */
  cardTail: string | null;
}

export type ProfileReason = 'alreadyIn' | 'sameNumber' | 'monthly' | 'card' | 'last';

export interface SuggestedProfile {
  id: string;
  reason: ProfileReason;
  /** The earlier charges behind a habit. */
  count: number | null;
  /** The number behind `sameNumber`, as the bank printed it. */
  number: string | null;
  sure: boolean;
}

export interface PickInput {
  row: { vendorKey: string; date: string; amountMinor: bigint; currency: string; cardTail: string | null };
  charges: readonly VendorCharge[];
  /** Another profile that already holds this purchase. */
  alreadyIn?: string | null;
  /** The profiles with a document of this vendor that carries the row's number. */
  numbered?: { profileIds: readonly string[]; number: string } | null;
}

const LAST_CHARGES = 5;
const CARD_CHARGES = 3;
const MONTHLY_CHARGES = 2;
const DAY_DRIFT = 3;

/** Days between two days of the month, round the month's end (the 31st is one day from the 1st). */
function dayDrift(a: string, b: string): number {
  const gap = Math.abs(Number(a.slice(8, 10)) - Number(b.slice(8, 10)));
  return Math.min(gap, Math.max(0, 31 - gap));
}

const newestFirst = (charges: readonly VendorCharge[]) => [...charges].sort((a, b) => b.date.localeCompare(a.date));
const onlyProfile = (charges: readonly VendorCharge[]): string | null => (charges.length > 0 && charges.every((c) => c.profileId === charges[0]!.profileId) ? charges[0]!.profileId : null);

/**
 * A fact (the purchase, or its number, in a profile) decides alone, and two that differ say nothing. Else the habits:
 * the same monthly charge, the card, the last charges; every one that speaks must name the same profile.
 */
export function pickProfile(input: PickInput): SuggestedProfile | null {
  const { row, alreadyIn } = input;
  const numbered = input.numbered?.profileIds.length === 1 ? input.numbered.profileIds[0]! : null;
  if (alreadyIn && numbered && alreadyIn !== numbered) return null;
  if (alreadyIn) return { id: alreadyIn, reason: 'alreadyIn', count: null, number: null, sure: true };
  if (numbered) return { id: numbered, reason: 'sameNumber', count: null, number: input.numbered!.number, sure: true };
  if (!row.vendorKey) return null;

  const mine = newestFirst(input.charges.filter((c) => c.vendorKeys.includes(row.vendorKey) && c.date <= row.date));
  const monthly = mine.filter((c) => c.date < row.date && c.currency === row.currency && c.amountMinor === row.amountMinor && dayDrift(c.date, row.date) <= DAY_DRIFT);
  const months = new Set(monthly.map((c) => c.date.slice(0, 7))).size;
  const onCard = row.cardTail ? mine.filter((c) => c.cardTail === row.cardTail) : [];
  const last = mine.slice(0, LAST_CHARGES);
  const spoke = [
    { reason: 'monthly' as const, id: months >= MONTHLY_CHARGES ? onlyProfile(monthly) : null, count: monthly.length },
    { reason: 'card' as const, id: onCard.length >= CARD_CHARGES ? onlyProfile(onCard) : null, count: onCard.length },
    { reason: 'last' as const, id: onlyProfile(last), count: last.length },
  ].flatMap((s) => (s.id ? [{ ...s, id: s.id }] : []));
  const first = spoke[0];
  if (!first || spoke.some((s) => s.id !== first.id)) return null;
  return { id: first.id, reason: first.reason, count: first.count, number: null, sure: spoke.length > 1 || first.count >= CARD_CHARGES };
}

/** The category the vendor's last charges in this profile all share, else null. */
export function usualCategory(charges: readonly VendorCharge[], profileId: string, vendorKey: string): string | null {
  if (!vendorKey) return null;
  const last = newestFirst(charges.filter((c) => c.profileId === profileId && c.vendorKeys.includes(vendorKey))).slice(0, LAST_CHARGES);
  const categoryId = last[0]?.categoryId ?? null;
  return categoryId && last.every((c) => c.categoryId === categoryId) ? categoryId : null;
}
