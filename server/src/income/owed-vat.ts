import type { IsoDate } from '../dates.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { DealerType } from '../issuing/types.js';
import type { LedgerStore, Organization, VatClientView } from '../repositories/ports.js';
import { vatPackFor } from '../vat-periods/pack.js';
import { owedVatDefaultOf } from './compose.js';

type Profile = Pick<Organization, 'id' | 'personalOwnerUserId' | 'profileType'>;

/**
 * MUT-2028 (ADR-571): the VAT rate an Owed on this profile is split at, on its posting date, or null when the profile
 * charges no VAT: a personal profile, no dealer type yet (tax identity first, issuer details after, ADR-474), or a
 * dealer its pack exempts (עוסק פטור). The rate is the pack's standard rate on that day (a rate change takes its date).
 */
export function owedVatRateFrom(organization: Profile, view: Pick<VatClientView, 'dealerType' | 'country'> | undefined, postingDate: IsoDate): number | null {
  if (!isBusinessProfile(organization) || !view?.dealerType) return null;
  const pack = vatPackFor(view.country);
  if (pack.dealer.exemptFromVat(view.dealerType as DealerType)) return null;
  const rate = pack.vat.rateOn(postingDate);
  return rate > 0 ? rate : null;
}

export async function owedVatRateOf(store: Pick<LedgerStore, 'vatPeriods'>, organization: Profile, postingDate: IsoDate): Promise<number | null> {
  if (!isBusinessProfile(organization)) return null;
  const view = (await store.vatPeriods.viewsOf([organization.id])).get(organization.id);
  return owedVatRateFrom(organization, view, postingDate);
}

/** MUT-2028: `owedVatDefault` and the rate for each of these profiles (GET /v1/me): the profile's setting, null where it charges no VAT. One read whatever their number. */
export async function owedVatDefaultsOf(store: Pick<LedgerStore, 'vatPeriods'>, organizations: readonly (Profile & Pick<Organization, 'owedPricesIncludeVat'>)[], today: IsoDate): Promise<Map<string, { owedVatDefault: boolean | null; owedVatRateBasisPoints: number | null }>> {
  const ids = organizations.filter((o) => isBusinessProfile(o)).map((o) => o.id);
  const views = ids.length ? await store.vatPeriods.viewsOf(ids) : new Map<string, VatClientView>();
  return new Map(
    organizations.map((o) => {
      const rate = owedVatRateFrom(o, views.get(o.id), today);
      return [o.id, { owedVatDefault: owedVatDefaultOf(rate !== null, o.owedPricesIncludeVat === true), owedVatRateBasisPoints: rate }];
    }),
  );
}
