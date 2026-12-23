import { useMemo } from 'react';
import { useAllExpenseCategories } from '../../data/expenseQueries';
import { useCustomerDirectory } from '../../data/queries';
import type { Names } from './budgetFormat';

/** The names a budget's lines show: every category (an archived one still names its line) and every customer. */
export function useBudgetNames(profileId: string): Names & { ready: boolean } {
  const categories = useAllExpenseCategories(profileId);
  const customers = useCustomerDirectory(profileId);
  return useMemo(
    () => ({
      categories: new Map((categories.data ?? []).map((c) => [c.id, c.name])),
      customers: new Map([...(customers.data?.values() ?? [])].map((c) => [c.id, c.name])),
      ready: !categories.isPending && !customers.isPending,
    }),
    [categories.data, categories.isPending, customers.data, customers.isPending],
  );
}
