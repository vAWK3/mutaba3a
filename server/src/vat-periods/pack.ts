import { countryRules, type CountryRules } from '../jurisdictions/index.js';
import type { VatClientView, VatPeriodRecord } from '../repositories/ports.js';
import type { VatPeriodKind } from './types.js';

/**
 * MUT-782 (ADR-343), MUT-911 (ADR-785): the rules that read a profile's VAT periods, by the country that picks its rules
 * (`rulesFactsOf`). A country with no layer files none; null (nothing confirmed, no issuer details) works as before.
 */
export function vatPackFor(country: string | null): CountryRules {
  return countryRules(country);
}

/** What a client files: the accountant's choice, else its business type's default, else none. */
export function effectiveKind(view: Pick<VatClientView, 'chosenKind' | 'dealerType' | 'country'>): VatPeriodKind {
  const { filed, defaultKind } = vatPackFor(view.country).vat.periods;
  if (!filed) return 'NONE';
  if (view.chosenKind !== null) return view.chosenKind;
  return view.dealerType === null ? 'NONE' : defaultKind(view.dealerType);
}

/** MUT-2519: how every yearly period's key ends (`2026-Y`), so a store can ask for a profile's yearly periods alone. */
export const YEARLY_KEY_END = '-Y';

/**
 * MUT-2519 (ADR-773): a yearly filer's current period is its newest yearly one. Books lets it hand over single months, and
 * a month's record is newer than January's yearly one: without this, handing over March would replace the year on the
 * owner's page and the accountant's desk.
 */
export function withYearlyLatest(view: VatClientView, yearly: VatPeriodRecord | undefined): VatClientView {
  return yearly && effectiveKind(view) === 'YEARLY' ? { ...view, latest: yearly } : view;
}
