import { Navigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { meQuery } from '../../session/me';
import { CheckingSession } from './BootScreens';
import type { ChoosePlanSearch } from './choosePlan';

/**
 * `/choose-plan` (MUT-365): where the website's "Choose <plan>" lands. Signed in, Home opens Billing › Subscribe on the
 * plan and period (HomeRedirect carries the overlay keys to the first profile). Signed out, /signup opens with them
 * picked; they ride the sign-up and come back after setup.
 */
export function ChoosePlanPage({ plan, period }: ChoosePlanSearch) {
  const session = useQuery({ ...meQuery, retryOnMount: false });
  if (session.isPending) return <CheckingSession />;
  if (session.data && plan) {
    return <Navigate to="/" search={{ billing: true, step: 'subscribe', billingPlan: plan, billingInterval: period ?? 'year' } as never} replace />;
  }
  if (session.data) return <Navigate to="/" replace />;
  // An odd plan may stay in the address; /signup's own parse drops it, so the picker opens on Starter.
  return <Navigate to="/signup" search={(plan ? { plan, period } : {}) as never} replace />;
}
