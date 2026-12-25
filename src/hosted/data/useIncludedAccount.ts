import { useQuery } from '@tanstack/react-query';
import { useMeOrNull } from '../session/me';
import { billingQuery } from './billingQueries';
import { planMoveOf } from './planMove';

/** MUT-2607: an included account is offered no plan. False while /v1/billing loads; the Billing drawer guards anyway. */
export function useIncludedAccount(): boolean {
  const me = useMeOrNull();
  const { data } = useQuery(billingQuery);
  return me !== null && data !== undefined && planMoveOf(data, me, new Date()) === 'included';
}
