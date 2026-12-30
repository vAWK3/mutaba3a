import type { HostedProfile, Me } from '../api/client';
import { isBusinessProfile } from './profileKind';

/**
 * MUT-2420 (ADR-785): which country's rules a business follows, as `/v1/me` says it. The server answers with what the
 * country brings (`capabilities`), so no screen compares a country's code. While `core_invoicing` is off a profile has
 * no `jurisdiction` and everything is offered, as before; a business that hasn't confirmed its country is the same.
 */
export type Jurisdiction = NonNullable<HostedProfile['jurisdiction']>;
export type Capability = Jurisdiction['capabilities'][number];
type WithJurisdiction = Pick<HostedProfile, 'jurisdiction'> | null | undefined;

/** The server asks a business for its billing address and issues for a country without rules of its own. */
export const coreInvoicingOn = (me: Pick<Me, 'user'> | null | undefined): boolean => me?.user.features.includes('core_invoicing') === true;

/** Whether the business's country brings this; true wherever the server doesn't say. */
export const offers = (profile: WithJurisdiction, capability: Capability): boolean => profile?.jurisdiction?.capabilities.includes(capability) ?? true;

/** MUT-2754: for what is the person's and not one business's (the plan's lines, a support topic): one of their businesses has it. True with no business yet: no country is known. */
export const someBusinessOffers = (me: Pick<Me, 'profiles'>, capability: Capability): boolean => {
  const businesses = me.profiles.filter(isBusinessProfile);
  return businesses.length === 0 || businesses.some((p) => offers(p, capability));
};

export interface CountryRules {
  currency: string | null;
  offers: (capability: Capability) => boolean;
}

/** What a country would bring to a business that isn't added yet; null until one is chosen. */
export function rulesOfCountry(me: Pick<Me, 'countryLayers'>, country: string): CountryRules | null {
  if (!country) return null;
  const layer = me.countryLayers?.find((l) => l.country === country);
  return { currency: layer?.currency ?? null, offers: (capability) => layer?.capabilities.includes(capability) ?? false };
}

/** An owner is asked to confirm the billing address: the business has none confirmed. */
export const billingAddressDue = (profile: Pick<HostedProfile, 'jurisdiction' | 'owned'> | null | undefined): boolean => profile?.owned === true && profile.jurisdiction?.confirmed === false;
