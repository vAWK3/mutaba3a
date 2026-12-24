import { impliedRate } from '../../components/conversionFormSchema';
import type { Conversion, HostedProfile } from '../../api/client';
import { parseConversionsPage, type ConversionsPageSearch } from '../../data/filters';
import { isSubmitter } from '../../data/roleAccess';
import { usePortalNav } from '../../session/features';

/** MUT-2550: who has the Currency exchange place, its address and its search. */

/** The portal_nav switch, for everyone who has exchanges (a firm's submitter has none). Business and personal. */
export function useConversionsPlace(profile: Pick<HostedProfile, 'role'>): boolean {
  return usePortalNav() && !isSubmitter(profile);
}

export type ConversionsPlaceSearch = ConversionsPageSearch & { q?: string };

export function parseConversionsPlace(raw: Record<string, unknown>): ConversionsPlaceSearch {
  const q = typeof raw.q === 'string' && raw.q !== '' ? raw.q : typeof raw.q === 'number' ? String(raw.q) : undefined;
  return { ...parseConversionsPage(raw), ...(q ? { q } : {}) };
}

/** Over what a row shows: both amounts and currencies, the day and the note. */
export function searchConversions(items: readonly Conversion[], q: string | undefined, dayOf: (day: string) => string): Conversion[] {
  const needle = q?.trim().toLocaleLowerCase();
  if (!needle) return [...items];
  return items.filter((c) => [c.amount, c.currency, c.toAmount, c.toCurrency, c.occurredOn, dayOf(c.occurredOn), c.notes ?? ''].join(' ').toLocaleLowerCase().includes(needle));
}

/** The exchange's rate as the drawer works it out: "1 USD = 3.6200 ILS"; null where an amount is zero. */
export function rateText(c: Pick<Conversion, 'amount' | 'currency' | 'toAmount' | 'toCurrency'>): string | null {
  const rate = impliedRate(c.amount, c.currency, c.toAmount, c.toCurrency);
  return rate === null ? null : `1 ${c.currency} = ${rate.toFixed(4)} ${c.toCurrency}`;
}
