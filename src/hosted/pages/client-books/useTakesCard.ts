import { useQuery } from '@tanstack/react-query';
import { billingQuery } from '../../data/billingQueries';
import { paymentsClosedOf } from '../../data/billingView';

/** MUT-2630: whether Take card can sell: not while a plan is bought per business (MUT-2751 brings that to the desk), nor while
 *  payments are closed (ADR-811). */
export function useTakesCard(): boolean {
  const billing = useQuery(billingQuery);
  return !billing.isPending && billing.data?.planRefusal === undefined && !paymentsClosedOf(billing.data);
}
