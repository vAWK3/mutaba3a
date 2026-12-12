import { useId } from 'react';
import { ErrorIcon } from '../../../components/icons/generated';
import { DateInput } from '../../../components/ui/DateInput';
import { Select } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { VendorPicker } from '../../components/VendorPicker';
import { HOSTED_CURRENCIES } from '../../format/currencies';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { suggestionKey } from '../../data/supplierCreditRules';
import type { CreditNoteReview } from './useCreditNoteReview';

/**
 * MUT-1809 (epic MUT-1402, pick A): "Apply to" in the To review drawer for a supplier's credit note. Up to three suggested
 * bills or expenses as one radio group (arrow keys move, each reads its number, supplier and what is left), the one whose
 * number the credit note names already chosen; the amount of the chosen one under it, capped at what fits. No suggestion:
 * the plain line "No open bill from <supplier>" and Keep as credit in the footer. "Other bill…" lists the supplier's other open
 * bills in the credit's currency (MUT-1826); a scan whose read lacks the supplier, amount, currency or day asks for them first.
 */
export function CreditNotePanel({ credit }: { credit: CreditNoteReview }) {
  const { t, language } = useLanguage();
  const ids = { heading: useId(), amount: useId() };
  const { read, suggestions, chosen } = credit;
  const asking = credit.ask.length > 0 ? <CreditAsk credit={credit} /> : null;
  if (!read) return asking;
  const money = (value: string) => formatDecimal(value, read.currency, language);
  return (
    <section className="hp-credit" aria-labelledby={ids.heading}>
      {asking}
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
      {credit.otherBills.length > 0 && (
        <Select aria-label={t('hosted.credits.otherBill')} value="" disabled={credit.pending} onChange={(event) => event.target.value && credit.pickOther(event.target.value)}>
          <option value="">{t('hosted.credits.otherBill')}</option>
          {credit.otherBills.map(({ key, suggestion }) => (
            <option key={key} value={key}>
              {[suggestion.reference ? t('hosted.credits.billN', { n: suggestion.reference }) : (suggestion.title ?? ''), formatDay(suggestion.date, language), t('hosted.credits.left', { amount: money(suggestion.left) })].filter(Boolean).join(' · ')}
            </option>
          ))}
        </Select>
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

/** The parts the scan's read lacks, asked first: supplier, amount, currency, day (only the missing ones). */
function CreditAsk({ credit }: { credit: CreditNoteReview }) {
  const { t } = useLanguage();
  const ids = { vendor: useId(), amount: useId(), currency: useId(), issueDate: useId() };
  const { ask, answers, answer } = credit;
  return (
    <div className="hp-credit-ask">
      {ask.includes('vendor') && (
        <div className="form-group">
          <label className="form-label" htmlFor={ids.vendor}>
            {t('hosted.bills.fields.vendor')}
          </label>
          <VendorPicker id={ids.vendor} profileId={credit.profileId} value={answers.vendor ?? ''} onChange={(value) => answer('vendor', value)} disabled={credit.pending} />
        </div>
      )}
      {(ask.includes('amount') || ask.includes('currency')) && (
        <div className="form-row">
          {ask.includes('amount') && (
            <div className="form-group">
              <label className="form-label" htmlFor={ids.amount}>
                {t('hosted.credits.amount')}
              </label>
              <input id={ids.amount} type="text" inputMode="decimal" dir="ltr" className="input" value={answers.amount ?? ''} disabled={credit.pending} onChange={(event) => answer('amount', event.target.value)} />
            </div>
          )}
          {ask.includes('currency') && (
            <div className="form-group">
              <label className="form-label" htmlFor={ids.currency}>
                {t('hosted.bills.fields.currency')}
              </label>
              <Select id={ids.currency} value={answers.currency ?? ''} disabled={credit.pending} onChange={(event) => answer('currency', event.target.value)}>
                <option value="" />
                {HOSTED_CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </Select>
            </div>
          )}
        </div>
      )}
      {ask.includes('issueDate') && (
        <div className="form-group">
          <label className="form-label" htmlFor={ids.issueDate}>
            {t('hosted.credits.date')}
          </label>
          <DateInput id={ids.issueDate} className="input" value={answers.issueDate ?? ''} disabled={credit.pending} onChange={(event) => answer('issueDate', event.target.value)} />
        </div>
      )}
    </div>
  );
}
