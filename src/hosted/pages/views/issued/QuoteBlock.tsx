import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../../components/ui/Button';
import { Input } from '../../../../components/ui/Input';
import { useLanguage } from '../../../../lib/i18n/core';
import { ApiError, apiErrorReason, type Currency, type IssuedDocument } from '../../../api/client';
import { RowButton, RowGroup } from '../../../components/YouRows';
import { useToast } from '../../../components/Toast';
import { useAttemptKey } from '../../../data/attemptKey';
import { useCancelPaymentRequest } from '../../../data/issuedQueries';
import { conversionDelta, shareText } from '../../../data/quotes';
import { formatDecimal } from '../../../format/DecimalAmount';
import { formatInstant } from '../../../format/dates';
import { usePortalNav } from '../../../session/features';

type Quote = NonNullable<IssuedDocument['quote']>;
type Conversion = Quote['conversions'][number];

/**
 * MUT-1975 (wireframe A, step 3): a quote's conversions under its facts, oldest first. Each row is the document it became
 * (type and number), the share and the outcome (with the change, when the lines were changed), the note on a second line,
 * and the issued total; a returned share (its request cancelled, its invoice fully credited) is struck through and reads
 * Returned. A row opens its document. Members and the accountant read the outcome and the note (N7).
 */
export function QuoteConversions({ quote, currency, onOpen }: { quote: Quote; currency: Currency; onOpen: (documentId: string) => void }) {
  const { t, language } = useLanguage();
  if (quote.conversions.length === 0) return null;
  const money = (amount: string) => formatDecimal(amount, currency, language);
  const shareOf = (c: Conversion) => {
    const share = shareText(c, quote.quoted);
    return 'percent' in share ? `${share.percent}%` : money(share.amount);
  };
  const outcomeOf = (c: Conversion) => {
    const delta = c.amended ? conversionDelta(c.covers, c.issued) : null;
    return `${t(`hosted.issue.quote.outcome.${c.outcome}`)}${delta ? ` · ‎${delta}` : ''}`;
  };
  return (
    <div data-testid="quote-conversions">
      <RowGroup label={t('hosted.issue.quote.conversions')}>
        {quote.conversions.map((c) => (
          <RowButton
            key={c.documentId}
            className={c.live ? 'hp-quote-conversion' : 'hp-quote-conversion hp-quote-conversion--returned'}
            label={`${t(`hosted.issue.types.${c.docType}`)} ${c.displayNumber}`}
            sub={
              <>
                <span>{c.live ? `${shareOf(c)} · ${outcomeOf(c)}` : shareOf(c)}</span>
                {c.note && (
                  <span className="hp-quote-conversion-note" dir="auto">
                    {c.note}
                  </span>
                )}
              </>
            }
            tail={<span className="hp-quote-conversion-tail">{c.live ? money(c.issued) : t('hosted.issue.quote.returned')}</span>}
            onClick={() => onOpen(c.documentId)}
          />
        ))}
      </RowGroup>
    </div>
  );
}

/**
 * MUT-1975 (N5): Cancel quote, in place under the title like a payment request's: one sentence that names the quote and
 * what follows (the rest no longer converts, its issued shares stay), an optional reason, and the action.
 */
export function QuoteCancelPanel({ profileId, doc, title, onClose }: { profileId: string; doc: IssuedDocument; title: string; onClose: () => void }) {
  const { t } = useLanguage();
  const toast = useToast();
  const cancel = useCancelPaymentRequest(profileId);
  const attempt = useAttemptKey();
  const [reason, setReason] = useState('');
  const place = usePortalNav();
  return (
    <section className="hp-issued-cancel" aria-labelledby="hp-quote-cancel-title" data-testid="quote-cancel-panel">
      <h2 id="hp-quote-cancel-title">{t('hosted.issue.quote.cancelTitle', { number: title })}</h2>
      <p className="hp-muted">{t('hosted.issue.quote.cancelBody', { number: title })}</p>
      <Input label={t('hosted.issue.paymentRequest.reason')} id="hp-quote-cancel-reason" value={reason} dir="auto" maxLength={300} onChange={(e) => setReason(e.target.value)} />
      <div className="hp-issued-actions">
        <Button
          variant="danger"
          isLoading={cancel.isPending}
          data-testid="quote-cancel-confirm"
          onClick={() =>
            cancel.mutate(
              { documentId: doc.id, reason: reason.trim() || null, key: attempt.keyFor({ cancel: doc.id }) },
              {
                onSuccess: () => {
                  attempt.succeeded();
                  onClose();
                  toast(t('hosted.issue.quote.cancelled', { number: title }));
                },
                onError: (error) => toast(error instanceof ApiError && apiErrorReason(error) === 'QUOTE_CONVERTED' ? t('hosted.issue.refusals.QUOTE_FULLY_CONVERTED') : t('hosted.issue.failed')),
              },
            )
          }
        >
          {t(place ? 'hosted.quotesPage.close' : 'hosted.issue.quote.cancelAction')}
        </Button>
        <Button variant="secondary" onClick={onClose} autoFocus>
          {t('common.close')}
        </Button>
      </div>
    </section>
  );
}

/** MUT-1975: a cancelled quote's record (CX number, date, reason), as a cancelled payment request shows its own. */
export function QuoteCancelledLine({ quote }: { quote: Quote }) {
  const { t, language } = useLanguage();
  if (!quote.cancellation) return null;
  return (
    <p data-testid="quote-cancelled">
      {t('hosted.issue.paymentRequest.cancelledLine', { number: quote.cancellation.displayNumber, date: formatInstant(quote.cancellation.cancelledAt, language) })}
      {quote.cancellation.reason ? ` · ${quote.cancellation.reason}` : ''}
    </p>
  );
}

/** MUT-1975 (N2): a document issued from a quote names it, with the percent of a percent share; the quote opens from here. */
export function FromQuoteFact({ profileId, fromQuote }: { profileId: string; fromQuote: NonNullable<IssuedDocument['fromQuote']> }) {
  const { t } = useLanguage();
  return (
    <div data-testid="issued-from-quote">
      <dt>{t('hosted.issue.types.QUOTE')}</dt>
      <dd>
        <Link className="hp-link" to={`/p/${profileId}/documents/issued/${fromQuote.id}`}>
          {t('hosted.issue.quote.fromQuote', { number: fromQuote.displayNumber })}
          {fromQuote.mode === 'PERCENT' && fromQuote.percent ? ` · ${fromQuote.percent}%` : ''}
        </Link>
      </dd>
    </div>
  );
}
