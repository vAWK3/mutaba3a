import { defaultPack, hasPack, packFor, type JurisdictionPack } from '../jurisdictions/index.js';
import type { VatClientView, VatPeriodRecord } from '../repositories/ports.js';
import type { VatPeriodKind } from './types.js';

/**
 * MUT-782 (ADR-343): the pack that reads a profile's VAT periods: the one for the country on its issuer details. A
 * profile with no issuer details carries no country yet (the accountant's chosen period still needs rules), so it falls
 * back to the default pack, like every caller on `boundary.test.ts`'s list; a country with no pack falls back too.
 */
export function vatPackFor(country: string | null): JurisdictionPack {
  return country !== null && hasPack(country) ? packFor(country) : defaultPack();
}

/** What a client files: the accountant's choice, else its business type's default, else none. */
export function effectiveKind(view: Pick<VatClientView, 'chosenKind' | 'dealerType' | 'country'>): VatPeriodKind {
  if (view.chosenKind !== null) return view.chosenKind;
  return view.dealerType === null ? 'NONE' : vatPackFor(view.country).vat.periods.defaultKind(view.dealerType);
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
