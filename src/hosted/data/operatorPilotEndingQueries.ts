import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

/** MUT-1108: Operator › Pilot ending's read. */
export const OPERATOR_PILOT_ENDING_KEY = ['operator', 'pilot-ending'] as const;

export function useOperatorPilotEnding() {
  return useQuery({ queryKey: OPERATOR_PILOT_ENDING_KEY, queryFn: ({ signal }) => api.operatorPilotEnding(signal) });
}
