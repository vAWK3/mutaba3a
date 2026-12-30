import { useQuery } from '@tanstack/react-query';
import { billingQuery } from './billingQueries';
import { paymentsClosedOf } from './billingView';

/** ADR-811: nobody can pay on this server now, so no button leads to a plan. */
export function usePaymentsClosed(): boolean {
  return paymentsClosedOf(useQuery(billingQuery).data);
}
