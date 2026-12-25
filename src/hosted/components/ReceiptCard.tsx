import { useEffect, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useLanguage } from '../../lib/i18n/core';
import type { ReceiptListItem } from '../api/client';
import { receiptStatusKey } from '../data/receiptFilters';
import { useReceiptDownload, useReceiptThumbnail } from '../data/receiptQueries';
import { trackReceiptPreviewOpened } from '../analytics/portalAnalytics';
import { DecimalAmount } from '../format/DecimalAmount';
import { formatDay } from '../format/dates';
import { EmailSourceMark } from './EmailSourceMark';
import { MoreActionsMenu, type MoreAction } from './MoreActionsMenu';
import { libraryFlagOf } from '../lib/booksCheckView';
import '../pages/check/booksCheck.css';
import '../pages/check/reviewMatch.css';

/**
 * One receipt in the Receipts gallery (MUT-260 D5, layout B): a thumbnail, its status, when it came in, and for a
 * filed receipt its expense's vendor and amount. A card asks for its picture only once it scrolls into view, then lets
 * the browser load it lazily. MUT-1332 (ADR-462): the server-made thumbnail when the receipt has one (PDFs too);
 * without one, an image shows its original and a PDF its tile.
 */
export interface ReceiptCardProps {
  profileId: string;
  item: ReceiptListItem;
  to: string;
  /** MUT-503 (DR5): the card's ⋯ menu; absent or empty, no ⋯. */
  actions?: readonly MoreAction[];
  /** MUT-503 (DR4): moved away; the card fades out before the list drops it. */
  leaving?: boolean;
  /** MUT-657: home shows no totals, so its cards keep the vendor and leave out a filed receipt's amount. */
  showAmount?: boolean;
  /** MUT-1333: the Receipts page's selection; absent (home), the card is only a link. */
  select?: CardSelection;
  /** MUT-1451: the card opens something in place (the client book's preview) instead of following `to`; a modified click still follows it. */
  onOpen?: () => void;
}

/** MUT-1333: `selecting` = a click picks instead of opening; `onPick` gets the modifier (Shift extends a range). */
export interface CardSelection {
  selecting: boolean;
  selected: boolean;
  onPick: (shift: boolean) => void;
}

/** True once the element has been in view (IntersectionObserver); at once where there is none to ask. */
function useSeen<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
    });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  return [ref, seen];
}

export function ImageThumb({ profileId, item }: { profileId: string; item: ReceiptListItem }) {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  const thumbnail = item.hasThumbnail === true;
  const original = useReceiptDownload(profileId, item.id, 'attachment', seen && !thumbnail);
  const small = useReceiptThumbnail(profileId, item.id, seen && thumbnail);
  const download = thumbnail ? small : original;
  const retried = useRef(false);
  return (
    <span ref={ref} className="hp-receipt-thumb">
      {download.data && (
        <img
          src={download.data.url}
          alt=""
          loading="lazy"
          onLoad={() => {
            retried.current = false;
          }}
          onError={() => {
            // An expired URL (D5): one more, then the tile stays blank.
            if (retried.current) return;
            retried.current = true;
            void download.refetch();
          }}
        />
      )}
    </span>
  );
}

export function ReceiptCard({ profileId, item, to, actions, leaving = false, showAmount = true, select, onOpen }: ReceiptCardProps) {
  const { t, language } = useLanguage();
  const isPdf = item.mimeType === 'application/pdf';
  const hasThumb = item.hasThumbnail === true;
  const status = item.filingStatus === 'FILED' ? 'filed' : 'to_review';
  // MUT-1054: the books check's word for a receipt still to review (words, never colour alone); none for a filed one.
  const flag = status === 'to_review' ? libraryFlagOf(item.id, item.checks) : null;
  return (
    <li className={`hp-receipt-card ${leaving ? 'hp-receipt-card-leaving' : ''} ${select?.selected ? 'hp-receipt-card-selected' : ''} ${select?.selecting ? 'hp-receipt-card-selecting' : ''}`} data-receipt-id={item.id} data-status={status} aria-hidden={leaving || undefined}>
      {select && (
        <button type="button" role="checkbox" aria-checked={select.selected} aria-label={t('hosted.receipts.library.selectOne', { name: item.filename })} className="hp-receipt-select press" onClick={(event) => select.onPick(event.shiftKey)}>
          <span className="hp-receipt-select-box" aria-hidden="true">
            {select.selected ? '✓' : ''}
          </span>
        </button>
      )}
      <Link
        to={to}
        className="hp-receipt-card-link"
        onClick={(event) => {
          // MUT-1333: in selection mode, or with Cmd/Ctrl, a click picks the receipt instead of opening it.
          if (select && (select.selecting || event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            select.onPick(event.shiftKey);
            return;
          }
          if (onOpen && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
            event.preventDefault();
            onOpen();
            return;
          }
          trackReceiptPreviewOpened(isPdf ? 'pdf' : 'image', hasThumb);
        }}
        aria-label={[t('hosted.receipts.open', { name: item.filename }), flag ? t(`hosted.booksCheck.lib.${flag.key}`) : ''].filter(Boolean).join(', ')}>
        {isPdf && !hasThumb ? (
          <span className="hp-receipt-thumb hp-receipt-thumb-pdf" aria-hidden="true">
            {t('hosted.receipts.pdf')}
          </span>
        ) : (
          <ImageThumb profileId={profileId} item={item} />
        )}
        <span className="hp-receipt-card-meta">
          <span className={`hp-receipt-chip hp-receipt-chip-${status}`}>{t(receiptStatusKey(item))}</span>
          <span className="hp-receipt-card-day">{formatDay(item.receivedOn, language)}</span>
        </span>
        {flag && (
          <span className="hp-receipt-card-meta hp-rc-flag">
            <span className={`hp-bc-chip hp-bc-chip-${flag.tone}`} data-books-check-flag={flag.key}>
              {t(`hosted.booksCheck.lib.${flag.key}`)}
            </span>
          </span>
        )}
        {/* MUT-1075, MUT-1080: where it came from is the email icon; its words show on hover (never a sentence of its own) */}
        {item.source === 'email' && (
          <span className="hp-receipt-card-meta">
            <EmailSourceMark label={t('hosted.emailIn.fromEmail')} />
          </span>
        )}
        {/* MUT-441: the server is reading it (the review page fills in when it's done). */}
        {item.reading === 'pending' && (
          <span className="hp-receipt-card-meta">
            <span className="hp-receipt-card-day">{t('hosted.receipts.reading')}</span>
          </span>
        )}
        {item.expense && (
          <span className="hp-receipt-card-expense">
            {item.expense.vendor || item.expense.title ? <bdi>{item.expense.vendor ?? item.expense.title}</bdi> : null}
            {showAmount && <DecimalAmount value={item.expense.amount} currency={item.expense.currency} />}
          </span>
        )}
      </Link>
      {actions && actions.length > 0 && (
        <MoreActionsMenu label={t('hosted.receipts.moreActions', { name: item.filename })} actions={actions} buttonClassName="hp-receipt-more" panelClassName="hp-receipt-menu">
          <span className="hp-receipt-more-chip hp-glass" aria-hidden="true">
            ⋯
          </span>
        </MoreActionsMenu>
      )}
    </li>
  );
}
