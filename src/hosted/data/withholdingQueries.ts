import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { profileKey } from '../session/me';
import type { Range } from './reports';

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
