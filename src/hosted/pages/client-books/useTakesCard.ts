import { useQuery } from '@tanstack/react-query';
import { billingQuery } from '../../data/billingQueries';

/** MUT-2630: whether Take card can sell: not while a plan is bought per business (MUT-2751 brings that to the desk). */
export function useTakesCard(): boolean {
  const billing = useQuery(billingQuery);
  return !billing.isPending && billing.data?.planRefusal === undefined;
}
