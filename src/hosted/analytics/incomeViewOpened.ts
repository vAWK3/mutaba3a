import { useEffect } from 'react';
import type { IncomeView } from '../data/filters';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-1413 (contract 2.48.0): `income_view_opened` once per view the person lands on in Income: the same event and
 * values as the phone's Income chips. Never signed out (ADR-024); never amounts, names or ids.
 */
export function useIncomeViewOpened(view: IncomeView | 'invoices', local: boolean) {
  useEffect(() => {
    if (!local) void trackPortal('income_view_opened', { view: view.replace('-', '_') });
  }, [view, local]);
}
