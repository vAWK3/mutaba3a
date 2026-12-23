import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { LedgerBooksState, LedgerDoor } from '../../api/client';
import { trackLedger } from '../../analytics/portalAnalytics';
import { Scene } from '../../components/Scene';
import { useBooksPreview, useOpenBooks } from '../../data/ledgerQueries';
import { formatMonth } from '../../format/ledger';

/** Before the books are open, while their history comes in, and when that stopped (ux.md F8). */
export function BooksGate({ door, state, writes }: { door: LedgerDoor; state: LedgerBooksState; writes: boolean }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const [asked, setAsked] = useState(false);
  const preview = useBooksPreview(door, asked && !state.books);
  const open = useOpenBooks(door);
  const start = () => {
    trackLedger('ledger_books_open_started');
    open.mutate(undefined);
  };
  const { replay } = state;
  const failed = replay?.status === 'FAILED';
  const percent = replay && replay.total > 0 ? Math.floor((replay.done / replay.total) * 100) : 0;
  return (
    <section className="hp-empty hp-gl-gate">
      <Scene name="books-not-open" />
      {!state.books ? (
        <>
          <h2>{t('hosted.ledgerBooks.notOpen')}</h2>
          {writes && state.canOpen && (
            <>
              {preview.data && (
                <p>
                  {preview.data.since
                    ? tp('hosted.ledgerBooks.dryRun', preview.data.records, { month: formatMonth(preview.data.since.slice(0, 7), language) })
                    : t('hosted.ledgerBooks.dryRunNone')}
                </p>
              )}
              {(preview.isError || open.isError) && <p className="hp-field-error" role="alert">{t('hosted.ledgerBooks.failed')}</p>}
              {/* The counts first, then the act: opening can't be undone. */}
              {preview.data ? (
                <Button onClick={start} isLoading={open.isPending} data-testid="ledger-open-books">
                  {t('hosted.ledgerBooks.openBooks')}
                </Button>
              ) : (
                <Button variant="secondary" onClick={() => (asked ? void preview.refetch() : setAsked(true))} isLoading={preview.isFetching} data-testid="ledger-open-books-check">
                  {t('hosted.ledgerBooks.openBooks')}
                </Button>
              )}
            </>
          )}
        </>
      ) : failed ? (
        <>
          <p className="hp-field-error" role="alert">
            {t('hosted.ledgerBooks.failed')}
          </p>
          {writes && (
            <Button variant="secondary" onClick={start} isLoading={open.isPending}>
              {t('hosted.states.unreachable.retry')}
            </Button>
          )}
        </>
      ) : (
        <>
          <div className="hp-progress hp-gl-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={t('hosted.ledgerBooks.openBooks')}>
            <span style={{ inlineSize: `${percent}%` }} />
          </div>
          {replay && replay.total > 0 && <p>{t('hosted.ledgerBooks.replaying', { a: String(replay.done), b: String(replay.total) })}</p>}
          <p className="hp-muted">{t('hosted.ledgerBooks.canLeave')}</p>
          {/* Read out at every tenth, not at every poll. */}
          <span className="sr-only" aria-live="polite">{`${Math.floor(percent / 10) * 10}%`}</span>
        </>
      )}
    </section>
  );
}
