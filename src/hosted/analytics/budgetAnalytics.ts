import { trackPortal, type BudgetEvent } from './portalAnalytics';

/** MUT-1520 (contract 2.251.0, epic MUT-1513): budgets. Never an amount, a currency, or a line's, category's or person's name. */
export function trackBudget(event: BudgetEvent, properties: Record<string, string | number | boolean> = {}): void {
  void trackPortal(event, properties);
}
