import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

/** MUT-1232: Operator › Moments' read. */
export const OPERATOR_MOMENTS_KEY = ['operator', 'moments'] as const;

export function useOperatorMoments() {
  return useQuery({ queryKey: OPERATOR_MOMENTS_KEY, queryFn: ({ signal }) => api.operatorMoments(signal) });
}

/** MUT-1230: one person's learned values, read only once an address is submitted. */
export function useOperatorMomentPerson(email: string | null) {
  return useQuery({ queryKey: ['operator', 'moments', 'person', email], queryFn: ({ signal }) => api.operatorMomentPerson(email ?? '', signal), enabled: email !== null });
}
