import type { Ref } from 'react';
import { Badge } from '../../components/ui/Badge';
import { useLanguage } from '../../lib/i18n/core';
import type { Currency } from '../api/client';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay } from '../format/dates';
import type { StatusLine } from '../pages/views/issuedStatus';

/** Arabic counts days in four forms (1, 2, 3-10, 11+); English and Hebrew use one and many. */
function overdueKey(language: string, days: number): string {
  if (days === 1) return 'overdueOne';
  if (language === 'ar' && days === 2) return 'overdueTwo';
  if (language === 'ar' && days >= 3 && days <= 10) return 'overdueFew';
  return 'overdueMany';
}

/** The state chip's words: "Overdue · 19 days" counts days in the language's forms. */
export function stateLabel(t: (key: string, vars?: Record<string, string>) => string, language: string, chip: StatusLine['chip']): string {
  return chip.key === 'OVERDUE' ? t(`hosted.issue.state.${overdueKey(language, chip.days ?? 1)}`, { days: String(chip.days) }) : t(`hosted.issue.state.${chip.key}`);
}

/**
 * MUT-1589: one line under the document's title: the state chip, what is still owed, when it is due. `role="status"`
 * announces a change once; `changed` plays the short tint after a payment (none under reduced motion, see hosted.css).
 */
export function IssuedStatusLine({ status, currency, changed = false, ref }: { status: StatusLine; currency: Currency; changed?: boolean; ref?: Ref<HTMLParagraphElement> }) {
  const { t, language } = useLanguage();
  const { chip, owed, due } = status;
  const label = stateLabel(t, language, chip);
  return (
    <p ref={ref} className={`hp-issued-line${changed ? ' hp-issued-line-changed' : ''}`} role="status" data-testid="issued-status-line">
      <Badge variant={chip.tone} size="sm" data-testid="issued-status">
        {label}
      </Badge>
      {owed && (
        <span data-testid="issued-still-owed">
          {owed.of
            ? t('hosted.issue.line.owedOf', { amount: formatDecimal(owed.amount, currency, language), gross: formatDecimal(owed.of, currency, language) })
            : t('hosted.issue.line.owed', { amount: formatDecimal(owed.amount, currency, language) })}
        </span>
      )}
      {due && <span>{t('hosted.issue.line.due', { date: formatDay(due, language) })}</span>}
    </p>
  );
}
