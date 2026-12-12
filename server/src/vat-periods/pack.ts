import { defaultPack, hasPack, packFor, type JurisdictionPack } from '../jurisdictions/index.js';
import type { VatClientView } from '../repositories/ports.js';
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
