import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import type { Currency, IssuedDocument } from '../../api/client';
import { useQuoteRounds } from '../../data/quotePlaceQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatAcceptedAt, formatDay, formatInstant } from '../../format/dates';
import './quotes.css';

/** The change in the total with its sign first, whatever the reading direction. */
const signed = (difference: string, currency: Currency, language: 'en' | 'ar' | 'he') => `‎${difference.startsWith('-') ? '−' : '+'}${formatDecimal(difference.replace('-', ''), currency, language)}`;

/**
 * MUT-2545 (ADR-764): a quote's rounds on its own page, newest first: each as it was sent, how the total and the lines
 * changed, what the customer asked and who confirmed. An earlier round opens from its row. One round with nothing asked
 * of it says nothing, so the block isn't there.
 */
export function QuoteRounds({ profileId, doc, onOpen }: { profileId: string; doc: IssuedDocument; onOpen: (documentId: string) => void }) {
  const { t, language } = useLanguage();
  const rounds = useQuoteRounds(profileId, doc.id, true);
  if (rounds.isError)
    return (
      <p className="hp-banner hp-banner-error" role="alert">
        {t('hosted.moneyPages.openFailed')}{' '}
        <Button variant="secondary" size="sm" onClick={() => void rounds.refetch()}>
          {t('hosted.states.unreachable.retry')}
        </Button>
      </p>
    );
  const items = rounds.data?.items ?? [];
  if (items.length < 2 && (items[0]?.requests.length ?? 0) === 0) return null;
  return (
    <section className="hp-quote-rounds" aria-labelledby="hp-quote-rounds-title" data-testid="quote-rounds">
      <h2 id="hp-quote-rounds-title">{t('hosted.quotesPage.rounds')}</h2>
      <ol>
        {items.map((round, i) => {
          const facts = (
            <>
              <span className="hp-quote-round-head">
                <span>
                  {t('hosted.quotesPage.round', { round: String(round.round) })} · {i === 0 ? t('hosted.quotesPage.now') : formatDay(round.date, language)}
                </span>
                <span>{formatDecimal(round.amount, round.currency as Currency, language)}</span>
              </span>
              <span className="hp-quote-round-changes">
                {round.difference && /[1-9]/.test(round.difference) && <bdi data-testid="quote-round-difference">{signed(round.difference, round.currency as Currency, language)}</bdi>}
                {round.added.length > 0 && <span>{t('hosted.quotesPage.added', { items: round.added.join(' · ') })}</span>}
                {round.removed.length > 0 && <span>{t('hosted.quotesPage.removed', { items: round.removed.join(' · ') })}</span>}
              </span>
            </>
          );
          return (
            <li key={round.id} data-testid="quote-round">
              {round.acceptance && (
                <p className="hp-quote-round-confirmed">
                  {t(`hosted.quotesPage.confirmedBy.${round.acceptance.source}`, { name: round.acceptance.name })} · {formatAcceptedAt(round.acceptance, language)}
                </p>
              )}
              {round.id === doc.id ? (
                <div className="hp-quote-round" aria-current="true">
                  {facts}
                </div>
              ) : (
                <button type="button" className="hp-quote-round press" onClick={() => onOpen(round.id)}>
                  {facts}
                </button>
              )}
              {round.requests.map((request) => (
                <p key={request.at} className="hp-quote-round-asked" data-testid="quote-round-asked">
                  <span>
                    {t('hosted.quotesPage.state.changes_asked')} · {formatInstant(request.at, language)}
                  </span>
                  <bdi dir="auto">{request.note}</bdi>
                </p>
              ))}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
