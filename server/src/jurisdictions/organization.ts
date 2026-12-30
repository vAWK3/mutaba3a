import type { LedgerStore } from '../repositories/ports.js';
import type { JurisdictionPack } from './pack.js';
import { organizationRules } from './registry.js';

/** What picks an organization's rules: its confirmed billing country, else its issuer details' country, else null. */
export interface OrganizationRulesFacts {
  country: string | null;
  /** The country is the owner's confirmed billing country: the issuer details follow it and can't name another. */
  confirmed: boolean;
  timezone: string;
  defaultCurrency: string;
}

type RulesStore = { issuing: Pick<LedgerStore['issuing'], 'rulesFactsOf'> };

/** An organization that is gone (a closed profile's kept documents) has no facts: its documents carry their own country. */
const GONE: OrganizationRulesFacts = { country: null, confirmed: false, timezone: 'UTC', defaultCurrency: '' };

/** MUT-2639 (ADR-785): the rules of each of these organizations, in one read. */
export async function rulesOfMany(store: RulesStore, organizationIds: readonly string[]): Promise<Map<string, JurisdictionPack>> {
  const facts = organizationIds.length ? await store.issuing.rulesFactsOf(organizationIds) : new Map<string, OrganizationRulesFacts>();
  return new Map(organizationIds.map((id) => [id, rulesFrom(facts.get(id))]));
}

export async function rulesOf(store: RulesStore, organizationId: string): Promise<JurisdictionPack> {
  return rulesFrom((await store.issuing.rulesFactsOf([organizationId])).get(organizationId));
}

/** MUT-2743: the owner's confirmed billing country, null while none is confirmed. */
export async function confirmedCountryOf(store: RulesStore, organizationId: string): Promise<string | null> {
  const facts = (await store.issuing.rulesFactsOf([organizationId])).get(organizationId);
  return facts?.confirmed ? facts.country : null;
}

export function rulesFrom(facts: OrganizationRulesFacts | undefined): JurisdictionPack {
  const known = facts ?? GONE;
  return organizationRules(known.country, known);
}
