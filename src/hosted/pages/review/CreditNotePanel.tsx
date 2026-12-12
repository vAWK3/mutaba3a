import { useId } from 'react';
import { ErrorIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { suggestionKey } from '../../data/supplierCreditRules';
import type { CreditNoteReview } from './useCreditNoteReview';

/**
 * MUT-1809 (epic MUT-1402, pick A): "Apply to" in the To review drawer for a supplier's credit note. Up to three suggested
 * bills or expenses as one radio group (arrow keys move, each reads its number, supplier and what is left), the one whose
 * number the credit note names already chosen; the amount of the chosen one under it, capped at what fits. No suggestion:
 * the plain line "No open bill from <supplier>" and Keep as credit in the footer.
 */
export function CreditNotePanel({ credit }: { credit: CreditNoteReview }) {
  const { t, language } = useLanguage();
  const ids = { heading: useId(), amount: useId() };
  const { read, suggestions, chosen } = credit;
  if (!read) return null;
  const money = (value: string) => formatDecimal(value, read.currency, language);
  return (
    <section className="hp-credit" aria-labelledby={ids.heading}>
      <h3 id={ids.heading} className="hp-credit-title">
        {t('hosted.credits.applyTo')}
      </h3>
      {credit.banner && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(credit.banner)}</span>
        </div>
      )}
      {suggestions.length === 0 ? (
        <p className="hp-credit-none">{t('hosted.credits.noBill', { s: read.vendor })}</p>
      ) : (
        <div role="radiogroup" aria-labelledby={ids.heading} className="hp-credit-options">
          {suggestions.map((s) => {
            const key = suggestionKey(s);
            const on = chosen !== null && suggestionKey(chosen) === key;
            const name = s.target.kind === 'bill' ? (s.reference ? t('hosted.credits.billN', { n: s.reference }) : (s.title ?? s.vendor ?? '')) : (s.title ?? s.vendor ?? t('hosted.credits.expense'));
            return (
              <label key={key} className={`hp-credit-option ${on ? 'hp-credit-option--on' : ''}`}>
                <input type="radio" name={ids.heading} checked={on} onChange={() => credit.choose(key)} disabled={credit.pending} />
                <span className="hp-credit-option-main">
                  <span dir="auto">{name}</span>
                  <span className="hp-credit-option-meta">
                    {formatDay(s.date, language)} · {t('hosted.credits.left', { amount: money(s.left) })}
                  </span>
                </span>
                {s.matchedBy === 'reference' && s.reference && <span className="hp-review-chip">{t('hosted.credits.ref', { n: s.reference })}</span>}
                {s.target.kind === 'expense' && <span className="hp-review-chip">{t('hosted.credits.paid')}</span>}
              </label>
            );
          })}
        </div>
      )}
      {chosen && (
        <div className="form-group hp-credit-amount">
          <label className="form-label" htmlFor={ids.amount}>
            {t('hosted.credits.amount')}
          </label>
          <input
            id={ids.amount}
            type="text"
            inputMode="decimal"
            dir="ltr"
            className={`input ${credit.amountMessage ? 'input-error' : ''}`}
            value={credit.amount}
            disabled={credit.pending}
            onChange={(event) => credit.setAmount(event.target.value)}
            aria-invalid={Boolean(credit.amountMessage)}
            aria-describedby={credit.amountMessage ? `${ids.amount}-error` : undefined}
          />
          {credit.amountMessage && (
            <p className="form-error" id={`${ids.amount}-error`}>
              {credit.amountMessage}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
