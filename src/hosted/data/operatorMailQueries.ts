import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

/** MUT-2052: Operator › Mail's read. */
export function useOperatorMail() {
  return useQuery({ queryKey: ['operator', 'mail'], queryFn: ({ signal }) => api.operatorMail(signal) });
}
