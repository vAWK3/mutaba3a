import { useQuery } from '@tanstack/react-query';
import { ApiError, api, type IssuingRules } from '../api/client';
import { profileKey } from '../session/me';

/**
 * MUT-1868 (ADR-544, T12): the issue drawer reads `/v1/issuing/rules` to know whether foreign-currency documents are on.
 * `currency.foreign` lists the currencies a document may also be issued in (empty while the operator feature
 * `issuing_foreign_currency` is off), so with it off nothing here shows and the drawer is today's.
 */
const RULES_STALE_MS = 5 * 60_000;
const notFound = (error: unknown) => error instanceof ApiError && error.status === 404;

export const rulesKey = (profileId: string) => profileKey(profileId, 'issuing', 'rules');

export function useIssuingRules(profileId: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: rulesKey(profileId),
    queryFn: ({ signal }) => api.issuingRules(profileId, signal),
    retry: (count, error) => !notFound(error) && count < 2,
    staleTime: RULES_STALE_MS,
  });
}

/** The foreign currencies the pack lets a document carry now (empty: the gate is off, or the answer is not in yet). */
export const foreignCurrenciesOf = (rules: IssuingRules | undefined | null): readonly string[] => rules?.rules?.currency.foreign ?? [];

/** Whether the pack offers 0% export as a VAT treatment (the gate is on). */
export const offersExport = (rules: IssuingRules | undefined | null): boolean => rules?.rules?.vatTreatments.some((v) => v.value === 'ZERO_RATED_EXPORT') ?? false;

/** An entry in this currency may be issued: the rules' base currency, or one they list. */
export const issuableCurrency = (currency: string, rules: IssuingRules | undefined | null): boolean => currency === (rules?.rules?.currency.base ?? 'ILS') || foreignCurrenciesOf(rules).includes(currency) || (rules?.rules?.currency.issuing ?? []).includes(currency);

/** The country of the issuer: a client elsewhere is "abroad". */
export const homeCountryOf = (rules: IssuingRules | undefined | null): string => rules?.country ?? 'IL';

/** MUT-2743: outside Israel a client's tax number is optional text, kept as typed (the server's core rules: scheme FREE_TEXT). */
export const freeTaxNumber = (rules: IssuingRules | undefined | null): boolean => rules?.rules?.taxId.scheme === 'FREE_TEXT';

/** The rate as shown: 4 decimals at most, cut from the server's string (never rounded here). */
export const shownRate = (rate: string): string => rate.replace(/^(\d+\.\d{4})\d*$/, '$1').replace(/^(\d+)$/, '$1.0000');

/** A rate the person typed: above zero, up to 6 digits before the point and 4 after it (the server's FX_RATE_INVALID rule). */
const RATE_PATTERN = /^\d{1,6}(\.\d{1,4})?$/;
export const validRate = (value: string): boolean => RATE_PATTERN.test(value.trim()) && /[1-9]/.test(value);

/** A rate as an integer of 10^-8 (the server keeps 8 decimals): exact, no float (hosted-portal.md §7.3). */
function scaledRate(rate: string): bigint | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(rate.trim());
  if (!match) return null;
  return BigInt(`${match[1]}${(match[2] ?? '').padEnd(8, '0').slice(0, 8)}`);
}

/** Where the person's rate lies against the official one, as the analytics event names it. */
export function rateDistance(own: string, official: string | null): { direction: 'up' | 'down' | 'none'; far: boolean } {
  const mine = scaledRate(own);
  const ref = official ? scaledRate(official) : null;
  if (mine === null || ref === null || ref <= 0n) return { direction: 'none', far: false };
  const gap = mine > ref ? mine - ref : ref - mine;
  return { direction: mine === ref ? 'none' : mine > ref ? 'up' : 'down', far: gap * 10n > ref };
}
