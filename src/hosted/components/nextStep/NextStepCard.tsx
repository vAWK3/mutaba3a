import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useRouter } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { FileIcon, PendingIcon, SuccessIcon, TaxInvoiceReceiptIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { NextStep } from '../../api/client';
import {
  actedProps,
  nextStepCardKind,
  offerLabelKey,
  placeLocation,
  shownProps,
  waitsLineKey,
  waitsReasonKey,
  type MoneyPath,
  type NextStepAction,
  type NextStepPlace,
} from '../../data/nextStep';
import { ClientPicker } from '../ClientPicker';

/**
 * MUT-1957 (ADR-558, Basel's option B): after money is saved the drawer becomes this card. It renders the server's `next`
 * and decides nothing:
 *  ISSUED  the document, with Show;
 *  OFFER   the offered document's Issue button, and Later;
 *  WAITS   the place it waits in, as a link (To issue, Without document), with MUT-1952's message when it was held or refused;
 *  NEEDS_CUSTOMER  a client picker (the seam MUT-1956 builds its full customer step on, see `onCustomerChosen`).
 * NONE shows no card: the caller keeps today's confirmation. Status shows only for a problem (a held or refused document).
 */

type Offer = NextStep['offers'][number];

export interface NextStepCardProps {
  profileId: string;
  next: NextStep;
  /** The saved line ("Payment recorded · $2,000 from Rami"). */
  saved: string;
  path: MoneyPath;
  currency: string;
  /** The client's documents preference, for analytics only. */
  preference?: string | null;
  /** OFFER: the Issue button. The caller opens the issue flow, or issues and replaces `next` with the answer. */
  onIssue?: (offer: Offer) => void | Promise<void>;
  /** OFFER: Later. The payment is already due its document, so it is already in To issue: nothing to call. */
  onLater: () => void;
  /** Leaving for the document or a place: the caller closes the drawer. */
  onLeave: () => void;
  /**
   * NEEDS_CUSTOMER, the seam for MUT-1956: the person chose a customer here. MUT-1956 replaces this picker with its
   * customer step (Add client, Skip where the type allows) and keeps this one callback.
   */
  onCustomerChosen?: (customerId: string) => void;
}

const track = (action: NextStepAction, path: MoneyPath, docType: string | null, preference: string | null | undefined) =>
  void trackPortal('money_next_step_acted', actedProps(action, path, docType, preference));

const hrefOf = (profileId: string, place: NextStepPlace) => {
  const { to, search } = placeLocation(profileId, place);
  const query = new URLSearchParams(search).toString();
  return query ? `${to}?${query}` : to;
};

export function NextStepCard({ profileId, next, saved, path, currency, preference, onIssue, onLater, onLeave, onCustomerChosen }: NextStepCardProps) {
  const { t } = useLanguage();
  const router = useRouter({ warn: false });
  const kind = nextStepCardKind(next);
  const shown = useRef<NextStep | null>(null);
  const [busy, setBusy] = useState(false);
  const [customerId, setCustomerId] = useState('');

  useEffect(() => {
    if (!kind || shown.current === next) return;
    shown.current = next;
    void trackPortal('money_next_step_shown', shownProps(next, path, currency, preference));
  }, [kind, next, path, currency, preference]);

  if (!kind) return null;

  const go = (to: string, search: Record<string, unknown>) => {
    onLeave();
    if (router) void router.navigate({ to, search } as never);
    else window.location.assign(to);
  };
  const openPlace = (event: MouseEvent, place: NextStepPlace) => {
    event.preventDefault();
    track('open_place', path, null, preference);
    const target = placeLocation(profileId, place);
    go(target.to, target.search);
  };

  const issue = async (offer: Offer) => {
    if (busy) return;
    track('issue', path, offer.docType, preference);
    setBusy(true);
    try {
      await onIssue?.(offer);
    } finally {
      setBusy(false);
    }
  };

  const line = (icon: ReactNode, content: ReactNode, tone?: 'ok') => (
    <p className={`hp-next-line${tone ? ` hp-next-line-${tone}` : ''}`}>
      {icon}
      <span>{content}</span>
    </p>
  );

  let card: ReactNode;
  if (kind === 'issued' && next.document) {
    const document = next.document;
    card = (
      <div className="hp-next-card" data-testid="next-step" data-state="issued">
        {line(<TaxInvoiceReceiptIcon size={18} />, t('hosted.settle.issue.issued', { number: String(document.number) }), 'ok')}
        <div className="hp-next-actions">
          <Button
            type="button"
            onClick={() => {
              track('open_place', path, null, preference);
              go(`/p/${profileId}/documents/issued/${document.id}`, { issued: true });
            }}
          >
            {t('hosted.settle.issue.show')}
          </Button>
        </div>
      </div>
    );
  } else if (kind === 'offer') {
    const offers = next.offers;
    card = (
      <div className="hp-next-card" data-testid="next-step" data-state="offer">
        <div className="hp-next-actions">
          {offers.map((offer, index) => (
            <Button key={`${offer.docType}-${index}`} type="button" isLoading={busy} keepLabelWhileLoading onClick={() => void issue(offer)}>
              {t(offerLabelKey(offer.docType))}
            </Button>
          ))}
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              track('later', path, null, preference);
              onLater();
            }}
          >
            {t('hosted.nextStep.later')}
          </Button>
        </div>
      </div>
    );
  } else if (kind === 'waits') {
    const place = next.place!;
    const reasonKey = waitsReasonKey(next, (key) => (t as unknown as { has?: (k: string) => boolean }).has?.(key) ?? true);
    card = (
      <div className="hp-next-card" data-testid="next-step" data-state="waits">
        {line(
          place === 'TO_ISSUE' ? <PendingIcon size={18} /> : <FileIcon size={18} />,
          <a className="hp-link" href={hrefOf(profileId, place)} onClick={(event) => openPlace(event, place)}>
            {t(waitsLineKey(next))}
          </a>,
        )}
        {reasonKey && <p className="hp-next-reason">{t(reasonKey)}</p>}
      </div>
    );
  } else {
    card = (
      <div className="hp-next-card" data-testid="next-step" data-state="needs_customer">
        <ClientPicker
          profileId={profileId}
          value={customerId}
          placeholder={t('hosted.income.clientPlaceholder')}
          canCreate
          onChange={(id) => {
            setCustomerId(id);
            track('choose_customer', path, null, preference);
            onCustomerChosen?.(id);
          }}
        />
      </div>
    );
  }

  return (
    <div className="hp-next">
      <p className="hp-next-saved" role="status">
        <SuccessIcon size={18} />
        <span>{saved}</span>
      </p>
      {card}
    </div>
  );
}
