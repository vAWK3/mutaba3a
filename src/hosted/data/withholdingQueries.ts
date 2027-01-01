import { useQuery } from '@tanstack/react-query';
import { api, type HostedProfile } from '../api/client';
import { profileKey, useMeOrNull } from '../session/me';
import { offers } from './jurisdiction';
import { isBusinessProfile } from './profileKind';
import type { Range } from './reports';

/**
 * MUT-1322 (ADR-710): `withholding_tax` in /v1/me.features (flag WITHHOLDING_TAX). Off or not named (an API that predates the
 * flag): the Withholding tax control and the Reports section stay hidden.
 */
export const withholdingTaxOn = (features: readonly string[] | undefined): boolean => features?.includes('withholding_tax') === true;

/** MUT-1322 (ADR-705): withholding tax per client over the report's range (GET /v1/summaries/withholding). */
export const withholdingKey = (profileId: string, range: Range) => profileKey(profileId, 'withholding', range.from, range.to);

export function useWithholdingSummary(profileId: string, range: Range, enabled: boolean) {
  return useQuery({
    queryKey: withholdingKey(profileId, range),
    queryFn: () => api.withholdingSummary(profileId, { from: range.from, to: range.to }),
    staleTime: 30_000,
    enabled,
  });
}

/** Where withholding tax is offered at all: a business profile, in a country that has it, with the flag on. */
export function useTakesWithholding(profile: HostedProfile): boolean {
  const on = withholdingTaxOn(useMeOrNull()?.user.features);
  return on && isBusinessProfile(profile) && offers(profile, 'WITHHOLDING');
}

/** MUT-2763: whether anything was withheld in the range. Home keeps the answer only, never the amounts (ADR-641). An API from before the totals says no. */
export function useAnythingWithheld(profileId: string, range: Range, enabled: boolean): boolean {
  const query = useQuery({
    queryKey: [...withholdingKey(profileId, range), 'any'],
    queryFn: async () => ((await api.withholdingSummary(profileId, { from: range.from, to: range.to })).totals?.length ?? 0) > 0,
    staleTime: 30_000,
    enabled,
  });
  return query.data === true;
}
