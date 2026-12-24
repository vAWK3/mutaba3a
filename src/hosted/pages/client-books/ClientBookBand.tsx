import { useEffect } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import '../../components/officeBook.css';
import { ChevronIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { withoutOpen } from '../ledger/ledgerRules';
import { useDeskReturn } from './deskPlace';
import { usePortalNav } from '../../session/features';
import { travelSide, type ClientStep } from './clientBookWriteRules';
import { setBookTravel, setLastBook } from './travel';

/**
 * MUT-1728 (ux.md §4, §11–§13, wireframe A with the next-client arrows): the acting-for band at the top of a client's
 * book. Opaque ink (the heavier material marks someone else's books), Back to the desk, ‹ › to the previous and next
 * client in the desk's list with «4 من 12» between them, the client's name, and a read-only chip while the owner has
 * writing off. The arrows stop at the ends (disabled, not removed, so the band doesn't shift) and are named for the
 * client they go to. Alt + the reading-direction arrow steps, in a book with no drawer open.
 */

export interface ClientBookBandProps {
  profileId: string;
  name: string;
  ownerName: string | null;
  step: ClientStep | null;
  /** A client's name by profile id, for the arrows' labels. */
  nameOf: (profileId: string) => string;
  /** The read-only chip's reason: the owner turned writing off, or the share is a reading one. Null: no chip. */
  readOnly: string | null;
  /** The search to keep when stepping (the section and the month stay). */
  search: Record<string, unknown>;
}

export function ClientBookBand({ profileId, name, ownerName, step, nameOf, readOnly, search }: ClientBookBandProps) {
  const { t, direction } = useLanguage();
  const navigate = useNavigate();
  const nav = usePortalNav();
  const back = useDeskReturn();

  const go = (arrow: 'previous' | 'next') => {
    const target = step?.[arrow];
    if (!target) return;
    setBookTravel(travelSide(arrow, direction));
    setLastBook(target);
    void navigate({ to: '/client-books/$profileId', params: { profileId: target }, search: { ...withoutOpen(search), panel: undefined } as never });
  };

  useEffect(() => {
    setLastBook(profileId);
  }, [profileId]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
      if (document.querySelector('[role="dialog"]')) return;
      const forward = direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
      go(event.key === forward ? 'next' : 'previous');
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const previous = step?.previous ?? null;
  const next = step?.next ?? null;
  return (
    <div className="hp-book-band" role="region" aria-label={t('hosted.officeBook.band', { client: name })} data-testid="client-book-band">
      <Link to="/client-books" search={back} className="hp-band-back" onClick={() => setLastBook(profileId)}>
        <ChevronIcon size={16} className="hp-band-chev hp-band-chev--start" />
        {t(nav ? 'hosted.clientBooks.backKept' : 'hosted.clientBooks.back')}
      </Link>
      {step && (
        <div className="hp-band-steps">
          <button type="button" className="hp-band-arrow hp-band-arrow--previous" disabled={!previous} aria-label={previous ? t('hosted.officeBook.previous', { client: nameOf(previous) }) : t('hosted.officeBook.previous', { client: '' }).trim()} onClick={() => go('previous')}>
            <ChevronIcon size={16} className="hp-band-chev" />
          </button>
          <span className="hp-band-position" data-testid="client-book-position">
            {t('hosted.officeBook.position', { a: String(step.index + 1), b: String(step.count) })}
          </span>
          <button type="button" className="hp-band-arrow hp-band-arrow--next" disabled={!next} aria-label={next ? t('hosted.officeBook.next', { client: nameOf(next) }) : t('hosted.officeBook.next', { client: '' }).trim()} onClick={() => go('next')}>
            <ChevronIcon size={16} className="hp-band-chev" />
          </button>
        </div>
      )}
      <h1 className="hp-band-name">
        {ownerName ? (
          <>
            <bdi dir="auto">{ownerName}</bdi> · <bdi dir="auto">{name}</bdi>
          </>
        ) : (
          <bdi dir="auto">{name}</bdi>
        )}
      </h1>
      {readOnly !== null && (
        <span className="hp-band-chip" title={readOnly} data-testid="client-book-read-only">
          {t('hosted.officeBook.readOnly')}
        </span>
      )}
    </div>
  );
}
