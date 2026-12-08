import { useEffect } from 'react';
import type { ExpenseView } from '../data/filters';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-1418 (contract 2.49.0): `expense_view_opened` once per Expenses view the person lands on. Never signed out (ADR-024);
 * never an amount, vendor or receipt. `null`: the page does not know its view yet, so nothing is sent.
 */
export function useExpenseViewOpened(view: ExpenseView | null, local: boolean) {
  useEffect(() => {
    if (view && !local) void trackPortal('expense_view_opened', { view });
  }, [view, local]);
}
