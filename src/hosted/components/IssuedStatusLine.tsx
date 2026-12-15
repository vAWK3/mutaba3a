import type { Ref } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import type { Currency } from '../api/client';
import { formatDecimal } from '../format/DecimalAmount';
import { formatDay, formatDayMonth } from '../format/dates';
import type { StatusLine } from '../pages/views/issuedStatus';
import { stateLabel } from './stateLabel';
import { StateChip } from './StateChip';

/**
 * MUT-1589: one line under the document's title: the state chip, what is still owed, when it is due. MUT-1975: a quote's
 * remaining amount and its date. `role="status"`
 * announces a change once; `changed` plays the short tint after a payment (none under reduced motion, see hosted.css).
 */
export function IssuedStatusLine({ status, currency, changed = false, ref }: { status: StatusLine; currency: Currency; changed?: boolean; ref?: Ref<HTMLParagraphElement> }) {
  const { t, language } = useLanguage();
  const { chip, owed, due } = status;
  const label = stateLabel(t, language, chip);
  return (
    <p ref={ref} className={`hp-issued-line${changed ? ' hp-issued-line-changed' : ''}`} role="status" data-testid="issued-status-line">
      <StateChip tone={chip.tone} testId="issued-status">
        {label}
      </StateChip>
      {owed && (
        <span data-testid="issued-still-owed">
          {owed.of
            ? t('hosted.issue.line.owedOf', { amount: formatDecimal(owed.amount, currency, language), gross: formatDecimal(owed.of, currency, language) })
            : t('hosted.issue.line.owed', { amount: formatDecimal(owed.amount, currency, language) })}
        </span>
      )}
      {due && <span>{t('hosted.issue.line.due', { date: formatDay(due, language) })}</span>}
      {/* MUT-1975 (wireframe A, step 3): a partly converted quote says what remains and until when, or that it expired. */}
      {status.quote && chip.key === 'QUOTE_PARTLY' && (
        <>
          <span data-testid="issued-quote-remaining">{t('hosted.issue.quote.remaining', { amount: formatDecimal(status.quote.remaining, currency, language) })}</span>
          {status.quote.expired ? (
            <StateChip tone="warning" testId="issued-quote-expired">
              {t('hosted.issue.state.QUOTE_EXPIRED')}
            </StateChip>
          ) : (
            status.quote.validUntil && <span className="hp-muted">{t('hosted.issue.state.QUOTE_OPEN', { date: formatDayMonth(status.quote.validUntil, language) })}</span>
          )}
        </>
      )}
    </p>
  );
}
