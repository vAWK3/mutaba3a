import { useLanguage } from '../../../lib/i18n/core';
import type { Currency } from '../../api/client';
import { formatDecimal } from '../../format/DecimalAmount';
import { isWhole } from './budgetFormat';

/** A budget figure: whole amounts without their empty decimals (₪4,200), anything else exact. */
export function BudgetAmount({ value, currency, className }: { value: string; currency: Currency; className?: string }) {
  const { language } = useLanguage();
  return <bdi className={className ? `hp-budget-amount ${className}` : 'hp-budget-amount'}>{formatDecimal(value, currency, language, isWhole(value))}</bdi>;
}
