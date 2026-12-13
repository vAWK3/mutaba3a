import { hasFeature } from '../features.js';
import type { JurisdictionPack } from '../jurisdictions/pack.js';
import { profileOwnerOf } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-667 (ADR-544, plan T12): whether a profile may issue in its pack's foreign currencies: its owner holds the operator
 * feature `issuing_foreign_currency` (as `invoicing`, checked on the owner, so co-owners and accountants see what the
 * owner's flag allows). A profile without an owner (an operator firm) has none. Read on every call, never cached.
 */
export async function foreignCurrencyOn(store: Pick<LedgerStore, 'features'>, organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId'>): Promise<boolean> {
  const owner = profileOwnerOf(organization);
  return owner !== null && hasFeature(store, owner, 'issuing_foreign_currency');
}

/** The currencies a document may be issued in: the pack's, plus its foreign ones while the gate is on. */
export function issuingCurrenciesOf(pack: Pick<JurisdictionPack, 'currency'>, foreignOn: boolean): string[] {
  const foreign = foreignOn ? (pack.currency.foreign?.currencies ?? []) : [];
  return [...pack.currency.issuing, ...foreign.filter((c) => !pack.currency.issuing.includes(c))];
}

/** The pack as the core reads it for this profile: `currency.issuing` widened by the gate (compose, documents due). */
export function withIssuingCurrencies<P extends Pick<JurisdictionPack, 'currency'>>(pack: P, foreignOn: boolean): P {
  return foreignOn && pack.currency.foreign ? { ...pack, currency: { ...pack.currency, issuing: issuingCurrenciesOf(pack, true) } } : pack;
}
