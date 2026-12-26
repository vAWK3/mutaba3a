import { moneyKindEvent, type MoneyKind } from '../data/moneyIn';
import { trackPortal } from './portalAnalytics';

/** MUT-2622 (contract 2.299.0): the kind and closed words only: never an amount, a month, a name or an id. */
export type MoneyInEvent = 'money_in_saved' | 'regular_month_answered';

export const trackMoneyInSaved = (kind: MoneyKind | null, repeats: boolean) => void trackPortal('money_in_saved', { kind: moneyKindEvent(kind), repeats });

export const trackMonthAnswered = (answer: 'received' | 'changed' | 'not_received' | 'undone', kind: MoneyKind | null | undefined, fromStatement: boolean) =>
  void trackPortal('regular_month_answered', { answer, kind: moneyKindEvent(kind), from_statement: fromStatement });
