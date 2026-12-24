import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../../components/ui/Button';
import { Input } from '../../../../components/ui/Input';
import { useLanguage } from '../../../../lib/i18n/core';
import { api, type IssuedDocument } from '../../../api/client';
import { trackQuoteAccept } from '../../../analytics/quoteAcceptAnalytics';
import { StateChip } from '../../../components/StateChip';
import { useToast } from '../../../components/Toast';
import { issuedKey } from '../../../data/issuedQueries';
import { usePortalNav } from '../../../session/features';
import { profileKey } from '../../../session/me';
import { acceptanceDayLimits, mailtoQuote, whatsappQuote } from '../../../data/quoteAccept';
import { formatAcceptedAt } from '../../../format/dates';

/**
 * MUT-2214 (epic MUT-2005, MUT-2010; W1 Get paid, A + Mark as accepted): the owner's side of a quote's acceptance.
 * Accepted: one chip with the name and the day (the good news the owner waits for), and, when the owner marked it
 * and nothing was issued from it, Undo. Not accepted: Share link (copy, WhatsApp, mail) and Mark as accepted, in place
 * under the title. A cancelled or fully issued quote offers neither.
 */
export function QuoteAcceptBlock({ profileId, doc, canIssue, number }: { profileId: string; doc: IssuedDocument; canIssue: boolean; number: string }) {
  const { t, language } = useLanguage();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [panel, setPanel] = useState<'share' | 'mark' | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [name, setName] = useState('');
  const today = acceptanceDayLimits(doc.documentDate);
  const [day, setDay] = useState(today.max);
  const acceptance = doc.acceptance ?? null;
  const status = doc.quote?.status;
  // MUT-2545: a round a newer one replaced is answered no more; Quotes says Confirmed where the old page said Accepted.
  const live = status !== 'CANCELLED' && status !== 'CONVERTED' && !doc.quoteRound?.replacedById;
  const place = usePortalNav();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: issuedKey(profileId, 'doc', doc.id) });
    for (const scope of ['list', 'quotes', 'rounds']) void queryClient.invalidateQueries({ queryKey: issuedKey(profileId, scope) });
    void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'documents-due') });
  };
  const link = useMutation({
    mutationFn: () => api.quoteAcceptLink(profileId, doc.id),
    onSuccess: (made) => {
      setUrl(made.url);
      trackQuoteAccept('quote_link_created', { first: made.openCount === 0 && made.lastOpenedAt === null });
    },
    onError: () => toast(t('hosted.quote.failed')),
  });
  const mark = useMutation({
    mutationFn: () => api.markQuoteAccepted(profileId, doc.id, { name: name.trim(), acceptedOn: day }),
    onSuccess: () => {
      trackQuoteAccept('quote_marked_accepted', {});
      setPanel(null);
      setName('');
      refresh();
    },
    onError: () => toast(t('hosted.quote.failed')),
  });
  const undo = useMutation({
    mutationFn: () => api.removeQuoteAcceptance(profileId, doc.id),
    onSuccess: refresh,
    onError: () => toast(t('hosted.quote.failed')),
  });
  const openShare = () => {
    setPanel(panel === 'share' ? null : 'share');
    if (!url && !link.isPending) link.mutate();
  };
  const message = url ? t('hosted.quote.shareMessage', { number, url }) : '';
  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast(t('hosted.quote.copied'));
    } catch {
      toast(t('hosted.quote.failed'));
    }
  };

  if (acceptance) {
    return (
      <p className="hp-issued-line hp-quote-accepted" role="status" data-testid="quote-accepted">
        <StateChip tone="paid" testId="quote-accepted-chip">
          {t(place ? 'hosted.quotesPage.state.confirmed' : 'hosted.quote.accepted')}
        </StateChip>
        <span>
          <bdi>{acceptance.name}</bdi> · {formatAcceptedAt(acceptance, language)}
        </span>
        {canIssue && acceptance.source === 'OWNER' && status !== 'CONVERTED' && (doc.quote?.conversions.length ?? 0) === 0 && (
          <Button variant="ghost" size="sm" isLoading={undo.isPending} onClick={() => undo.mutate()} data-testid="quote-unmark">
            {t('hosted.quote.undoMark')}
          </Button>
        )}
      </p>
    );
  }
  if (!canIssue || !live) return null;
  return (
    <section className="hp-quote-accept" aria-label={t('hosted.quote.shareLink')} data-testid="quote-accept-block">
      <div className="hp-issued-actions">
        <Button variant="secondary" size="sm" aria-expanded={panel === 'share'} onClick={openShare} data-testid="quote-share-link">
          {t('hosted.quote.shareLink')}
        </Button>
        <Button variant="ghost" size="sm" aria-expanded={panel === 'mark'} onClick={() => setPanel(panel === 'mark' ? null : 'mark')} data-testid="quote-mark-accepted">
          {t(place ? 'hosted.quotesPage.markConfirmed' : 'hosted.quote.markAccepted')}
        </Button>
      </div>
      {panel === 'share' && (
        <div className="hp-quote-share" data-testid="quote-share-panel">
          {link.isPending && <p className="hp-muted">{t('common.loading')}</p>}
          {url && (
            <>
              <p className="hp-quote-share-url" dir="ltr">
                {url}
              </p>
              <div className="hp-issued-actions">
                <Button variant="secondary" size="sm" onClick={() => void copy()} data-testid="quote-share-copy">
                  {t('hosted.quote.copy')}
                </Button>
                <a className="btn btn-secondary btn-sm" href={whatsappQuote(message)} target="_blank" rel="noopener noreferrer" data-testid="quote-share-whatsapp">
                  {t('hosted.quote.whatsapp')}
                </a>
                <a className="btn btn-secondary btn-sm" href={mailtoQuote(t('hosted.quote.mailSubject', { number }), message)} data-testid="quote-share-mail">
                  {t('hosted.quote.mail')}
                </a>
              </div>
            </>
          )}
        </div>
      )}
      {panel === 'mark' && (
        <form
          className="hp-quote-mark"
          data-testid="quote-mark-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim().length >= 2 && !mark.isPending) mark.mutate();
          }}
        >
          <Input label={t('hosted.quote.markName')} id="hp-quote-mark-name" value={name} dir="auto" maxLength={80} onChange={(e) => setName(e.target.value)} />
          <Input label={t('hosted.quote.markDay')} id="hp-quote-mark-day" type="date" value={day} min={today.min} max={today.max} onChange={(e) => setDay(e.target.value)} />
          <div className="hp-issued-actions">
            <Button variant="primary" type="submit" isLoading={mark.isPending} disabled={name.trim().length < 2 || !day} data-testid="quote-mark-save">
              {t(place ? 'hosted.quotesPage.markConfirmed' : 'hosted.quote.markAccepted')}
            </Button>
            <Button variant="secondary" onClick={() => setPanel(null)}>
              {t('common.close')}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
