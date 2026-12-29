import { capabilitiesOf, countryRules, packFor, registeredCountries, type CountryLayer, type OrganizationRulesFacts } from '../jurisdictions/index.js';

/** MUT-2420: every country with rules of its own, and what it brings. */
export const countryLayers = (): CountryLayer[] => registeredCountries().map((country) => ({ country, currency: packFor(country).currency.base, capabilities: capabilitiesOf(packFor(country)) }));

const DAY_MS = 86_400_000;

/** MUT-2420 (ADR-785): a business's rules as /v1/me tells a client. `confirmBy` is the last day it works unconfirmed. */
export function jurisdictionViewOf(facts: Pick<OrganizationRulesFacts, 'country' | 'confirmed'> | undefined, deadline: Date | null) {
  const country = facts?.country ?? null;
  const confirmed = facts?.confirmed === true;
  return {
    country,
    confirmed,
    confirmBy: confirmed || !deadline ? null : new Date(deadline.getTime() - DAY_MS).toISOString().slice(0, 10),
    capabilities: capabilitiesOf(countryRules(country)),
  };
}
