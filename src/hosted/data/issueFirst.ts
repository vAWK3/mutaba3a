import type { IssuedDocType, IssuingRules, TypeSuggestion } from '../api/client';
import { taxSetByBusiness } from './ownTax';

/**
 * MUT-2141 (epic MUT-2132, ADR-637, layout A): Issue document leads wherever income is added, on the type suggested for
 * the client. `issue_first` in /v1/me names the flag; off, every surface is what it was.
 */
export const issueFirstOn = (features: readonly string[] | undefined): boolean => features?.includes('issue_first') === true;

/** The contract's `from` for the portal's places (docs/analytics/events.json 2.181.0). Home passes `home` and nothing else. */
export type IssueFrom = 'income_header' | 'customer_page' | 'owed_row' | 'received_row' | 'to_issue' | 'special_corner' | 'home' | 'next_step' | 'document_menu' | 'result_card';

/** The contract's `type_source` / `suggested_source`: the server's source in lower case, a preset or a tap. */
export type SuggestionSource = 'preference' | 'last_to_client' | 'last_by_business' | 'profile_preference' | 'default';
export type TypeSource = SuggestionSource | 'preset' | 'chosen' | 'next_step';

export const sourceOf = (suggestion: Pick<TypeSuggestion, 'source'>): SuggestionSource => suggestion.source.toLowerCase() as SuggestionSource;

/** The three learned sources are the only ones that say why (an icon, when the `suggested` icon exists); a default and the business's own preference say nothing. */
export const LEARNED_SOURCES: readonly SuggestionSource[] = ['preference', 'last_to_client', 'last_by_business'];

export const typeProp = (type: IssuedDocType): Lowercase<IssuedDocType> => type.toLowerCase() as Lowercase<IssuedDocType>;

/** What the drawer opens on when nothing was suggested: the business type's default among what it may issue. */
export function defaultTypeOf(allowed: readonly IssuedDocType[], preferred: IssuedDocType | undefined): IssuedDocType | undefined {
  return preferred && allowed.includes(preferred) ? preferred : allowed[0];
}

const dealerOf = (rules: IssuingRules | undefined | null, dealerType: string | undefined) => rules?.rules?.dealerTypes.find((d) => d.value === dealerType);

/** What this business type may issue, in the order the pack shows it (empty until the rules are in). */
export const issuableTypesOf = (rules: IssuingRules | undefined | null, dealerType: string | undefined): IssuedDocType[] => [...(dealerOf(rules, dealerType)?.issues ?? [])];

/** The pack's default type for this business type. */
export const defaultTypeFor = (rules: IssuingRules | undefined | null, dealerType: string | undefined): IssuedDocType | undefined => dealerOf(rules, dealerType)?.defaultType;

export interface EntryTypes {
  owed: readonly IssuedDocType[];
  received: readonly IssuedDocType[];
}

/** MUT-2420: what a recorded Owed or Received may become where no country layer applies (one business type); undefined under a country's own rules, whose lists the screens keep. */
export const ownEntryTypes = (rules: IssuingRules | undefined | null): EntryTypes | undefined => (taxSetByBusiness(rules) ? rules?.rules?.dealerTypes[0]?.entryTypes : undefined);
