import { useEffect, useId, useRef, useState } from 'react';
import { ErrorIcon, ExpandIcon, CollapseIcon } from '../../../../components/icons/generated';
import { Button } from '../../../../components/ui/Button';
import { useLanguage } from '../../../../lib/i18n/core';
import type { Currency, IssuedDocument } from '../../../api/client';
import { useDocumentEvents } from '../../../data/documentHistoryQueries';
import { clockOf, byDay, dayLabelOf, HISTORY_VISIBLE, historyRows, lastSendFailed } from './documentLog';

/**
 * MUT-1909 (epic MUT-1586, layout A): the document's log as one closed row in the rail (and first in the list's panel):
 * History, the count, and an error mark only while the last send went wrong. It opens in place, newest first, a day at a
 * time, six entries and then Show all. Entries carry no actions: Send again stays the bar's main button.
 * The page holds whether it is open, so the Delivery fact's link can open it too.
 */
export function DocumentHistory({ profileId, doc, open, onToggle }: { profileId: string; doc: IssuedDocument; open: boolean; onToggle: () => void }) {
  const { t, language } = useLanguage();
  const events = useDocumentEvents(profileId, doc.id);
  const panelId = useId();
  const items = events.data?.items;
  const rows = items ? historyRows(t, language, doc.currency as Currency, items) : [];
  const problem = items ? lastSendFailed(items) : false;
  // The panel's content is mounted from the first opening and kept, so closing it again is only a motion.
  const [everOpened, setEverOpened] = useState(open);
  if (open && !everOpened) setEverOpened(true);
  const [showAll, setShowAll] = useState(false);
  // R11: while the list is open, an entry that arrives (a resend) gets the row flash; closed, only the count changes.
  const count = rows.length;
  const [seen, setSeen] = useState(count);
  const [flashFrom, setFlashFrom] = useState<number | null>(null);
  if (count !== seen) {
    setSeen(count);
    if (seen > 0 && count > seen && open) setFlashFrom(seen);
  }
  const firstRevealed = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (showAll) firstRevealed.current?.focus();
  }, [showAll]);

  const visible = showAll ? rows : rows.slice(0, HISTORY_VISIBLE);
  const groups = everOpened ? byDay(visible) : [];
  const label = t('hosted.issue.history.title');
  let index = 0;

  return (
    <section className="hp-history" aria-labelledby={`${panelId}-title`} data-testid="document-history">
      <h2 id={`${panelId}-title`} className="hp-history-head">
        <button type="button" className="hp-history-row press" aria-expanded={open} aria-controls={panelId} onClick={onToggle} data-testid="history-toggle">
          <span className="hp-history-name">{label}</span>
          {problem && (
            <span className="hp-history-problem" data-testid="history-problem">
              <ErrorIcon size={16} />
            </span>
          )}
          {items && (
            <span className="hp-history-count num" data-testid="history-count">
              {count}
            </span>
          )}
          {open ? <CollapseIcon size={16} /> : <ExpandIcon size={16} />}
        </button>
      </h2>
      <div id={panelId} className="hp-history-panel" data-open={open} inert={!open} data-testid="history-panel">
        <div className="hp-history-inner">
          {everOpened && events.isError && (
            <div className="hp-history-failed">
              <p className="hp-muted" role="alert">
                {t('hosted.issue.history.failed')}
              </p>
              <Button type="button" variant="secondary" size="sm" onClick={() => void events.refetch()}>
                {t('hosted.pdfPages.retry')}
              </Button>
            </div>
          )}
          {everOpened && events.isPending && (
            <div className="hp-history-skeleton" aria-hidden="true">
              <span />
              <span />
            </div>
          )}
          {groups.map((group) => (
            <div key={group.day} className="hp-history-day">
              <h3 className="hp-history-day-title">{dayLabelOf(group.rows[0]!.at, language, t)}</h3>
              <ul className="hp-history-list">
                {group.rows.map((row) => {
                  const mine = index++;
                  return (
                    <li
                      key={row.key}
                      ref={showAll && mine === HISTORY_VISIBLE ? firstRevealed : undefined}
                      tabIndex={showAll && mine === HISTORY_VISIBLE ? -1 : undefined}
                      className={`hp-history-entry${flashFrom !== null && row.order >= flashFrom ? ' hp-row-flash' : ''}`}
                      data-problem={row.problem || undefined}
                    >
                      <span className="hp-history-text" dir="auto">
                        {row.problem && <ErrorIcon size={16} className="hp-history-entry-icon" />}
                        {row.text}
                      </span>
                      <time className="hp-history-time num" dateTime={row.at}>
                        {clockOf(row.at, language)}
                      </time>
                      {row.person && (
                        <span className="hp-history-person" dir="auto" aria-hidden="true">
                          {row.person}
                        </span>
                      )}
                      {row.by && <span className="sr-only">{row.by}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          {everOpened && !showAll && rows.length > HISTORY_VISIBLE && (
            <button type="button" className="hp-link-button hp-history-all press" onClick={() => setShowAll(true)} data-testid="history-show-all">
              {t('hosted.issue.history.showAll', { n: rows.length })}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
