import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';

/** MUT-1233: Operator › Product news' read (the issues, the flag, the step-up window). */
export const OPERATOR_PRODUCT_NEWS_KEY = ['operator', 'product-news'] as const;

export function useOperatorProductNews() {
  return useQuery({ queryKey: OPERATOR_PRODUCT_NEWS_KEY, queryFn: ({ signal }) => api.operatorProductNews(signal) });
}
