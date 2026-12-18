import { useEffect } from 'react';
import type { ExpenseView } from '../data/filters';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-1418 (contract 2.49.0): `expense_view_opened` once per Expenses view the person lands on. Never signed out (ADR-024);
 * never an amount, vendor or receipt. `null`: the page does not know its view yet, so nothing is sent.
 * MUT-2150: Receipts is Documents' list, so both send `documents` with the layout shown (`list` or `grid`).
 */
export function useExpenseViewOpened(view: ExpenseView | null, layout: 'list' | 'grid', local: boolean) {
  useEffect(() => {
    if (!view || local) return;
    if (view === 'documents' || view === 'receipts') void trackPortal('expense_view_opened', { view: 'documents', layout });
    else void trackPortal('expense_view_opened', { view });
  }, [view, layout, local]);
}
