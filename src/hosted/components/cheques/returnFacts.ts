import type { Language } from '../../../lib/i18n/types';
import { isolateAmount } from '../../../lib/utils';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';

/** MUT-2216: what the person recorded when a cheque bounced (the cheque's own fields, or the statement line's cheque). */
export interface ReturnFacts {
  returnedOn: string | null;
  returnReason: { ar: string; en: string; he: string } | null;
  returnReasonNote: string | null;
  bankFee: { amount: string; currency: string } | null;
}

/** "Insufficient funds · 5 Dec · Fee ₪28.50": the bank's reason (or the person's words), the day, the fee; empty parts left out. */
export function returnFactsText(facts: ReturnFacts, language: Language, feeLabel: (amount: string) => string): string {
  const reason = facts.returnReason?.[language === 'ar' || language === 'he' ? language : 'en'] ?? facts.returnReasonNote ?? null;
  const fee = facts.bankFee ? feeLabel(isolateAmount(formatDecimal(facts.bankFee.amount, facts.bankFee.currency as never, language))) : null;
  return [reason, facts.returnedOn ? formatDay(facts.returnedOn, language) : null, fee].filter((p): p is string => !!p).join(' · ');
}
