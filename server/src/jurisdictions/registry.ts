import { coreRules, coreRulesFor, type CountryRules, type OrganizationFacts } from './core.js';
import { IL_PACK } from './il/index.js';
import type { JurisdictionPack } from './pack.js';

/**
 * MUT-741 (ADR-287): the packs by country. `issuing/jurisdictions.ts` (MUT-740) says which countries are LIVE on this
 * server; this says which have rules at all. A live country must have a pack (a test holds it).
 */
const PACKS = new Map<string, JurisdictionPack>([[IL_PACK.country, IL_PACK]]);

/** TESTS ONLY: stands a pack in for a country that has none yet (a route test of "a second live country"); returns its undo. */
export function registerPackForTests(pack: JurisdictionPack): () => void {
  PACKS.set(pack.country, pack);
  return () => void PACKS.delete(pack.country);
}

export function hasPack(country: string): boolean {
  return PACKS.has(country);
}

export function registeredCountries(): string[] {
  return [...PACKS.keys()];
}

/** The pack for a country; throws for one with no pack (the live-jurisdiction guard refuses those before they get here). */
export function packFor(country: string): JurisdictionPack {
  const pack = PACKS.get(country);
  if (!pack) throw new Error(`No jurisdiction pack for ${country}`);
  return pack;
}

/**
 * MUT-2639, MUT-911 (ADR-785): an organization's rules. Its country's layer; the core rules where its country has none.
 * `null` is not a country: it is an organization whose owner has not confirmed a billing address and that has no issuer
 * details. It works as it did before billing addresses existed, which was under the first pack, until it confirms.
 */
export function organizationRules(country: string | null, organization: OrganizationFacts): JurisdictionPack {
  if (country === null) return IL_PACK;
  return PACKS.get(country) ?? coreRules(country, organization);
}

/** The same, for a caller that reads neither the clock nor the currency. */
export function countryRules(country: string | null): CountryRules {
  if (country === null) return IL_PACK;
  return PACKS.get(country) ?? coreRulesFor(country);
}

/** Boot check (MUT-741): a country the server says is live must have rules, or it would be live for nothing. */
export function assertPacksFor(live: readonly string[]): void {
  const missing = live.filter((country) => !hasPack(country));
  if (missing.length > 0) throw new Error(`INVOICING_JURISDICTIONS lists ${missing.join(', ')}: no jurisdiction pack for ${missing.length > 1 ? 'them' : 'it'}`);
}

/**
 * What a new account or business starts with when the request names neither and no country is known yet, as before
 * ADR-785. The owner's own currency and time zone replace them; nothing here is read once a country is confirmed.
 */
export const BEFORE_COUNTRY_KNOWN = { currency: IL_PACK.currency.base, timezone: IL_PACK.timezone } as const;
