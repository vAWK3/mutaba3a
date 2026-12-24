import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { cn } from '../../../lib/utils';
import type { Waiting, WaitingGroup, WaitingItem } from '../../data/waitingQueries';
import { useOnline } from '../../data/useOnline';
import { CLOCK_24H } from '../../format/dates';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { GROUP_SHOWN, type AnyFilterKey, type Door, type FilterChip, type Offer } from './waitingRules';
import { SOURCE_TITLE, amountOf, factsOf, titleOf } from './waitingWords';
import './waiting.css';

/** MUT-2542: the pieces the profile's Waiting for you and the accountant's draw the same way. */

/** The filters. While the first reading is on its way All is alone: no zero stands in for a count. */
export function WaitingFilters<K extends AnyFilterKey>({ chips, value, onChange }: { chips: FilterChip<K>[]; value: K | undefined; onChange: (next: K | undefined) => void }) {
  const { t } = useLanguage();
  return (
    <div className="segment-tabs hp-wait-filters" role="group" aria-label={t('hosted.nav.places.waiting')}>
      {chips.map((chip) => {
        const on = chip.key === (value ?? 'all');
        return (
          <button key={chip.key} type="button" aria-pressed={on} className={cn('segment-tab', on && 'segment-tab-active')} onClick={() => onChange(chip.key === 'all' ? undefined : chip.key)}>
            {t(`hosted.waiting.filter.${chip.key}`)}
            {chip.count !== undefined && <span className="segment-tab-count">{chip.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export interface RowProps {
  source: WaitingGroup['source'];
  item: WaitingItem;
  door: Door;
  onOpen: () => void;
}

/** One row, one press: its name, its facts, the amount and the one thing to do. */
export function WaitingRow({ source, item, door, onOpen }: RowProps) {
  const { t, language } = useLanguage();
  const amount = amountOf(item, language);
  const facts = factsOf(source, item, t, language);
  const inside = (
    <>
      <span className="hp-wait-main">
        <span className="hp-wait-name" dir="auto">
          {titleOf(source, item, t, language)}
        </span>
        {facts.length > 0 && (
          <span className="hp-wait-facts">
            {facts.map((fact, i) => (
              <span key={i}>
                {i > 0 && ' · '}
                <bdi>{fact}</bdi>
              </span>
            ))}
          </span>
        )}
      </span>
      {amount && (
        <span className="hp-wait-amount">
          <bdi>{amount}</bdi>
        </span>
      )}
      <span className="hp-wait-act">{t(`hosted.waiting.action.${item.action}`)}</span>
    </>
  );
  return (
    <li>
      {door.at === 'page' ? (
        <Link to={door.to} {...(door.search ? { search: door.search as never } : {})} className="hp-wait-row press" data-source={source} onClick={onOpen}>
          {inside}
        </Link>
      ) : (
        <button type="button" className="hp-wait-row press" data-source={source} onClick={onOpen}>
          {inside}
        </button>
      )}
    </li>
  );
}

/** A group: its name and count, then the first rows (All) or every one read (its filter). The name leads to the group's own page where it has one. */
export function WaitingGroupList({ group, page, brief, onAll, row }: { group: WaitingGroup; page: { to: string; search?: Record<string, string> } | null; brief: boolean; onAll: () => void; row: (item: WaitingItem) => ReactNode }) {
  const { t } = useLanguage();
  const id = useId();
  const title = t(SOURCE_TITLE[group.source]);
  const rows = brief ? group.items.slice(0, GROUP_SHOWN) : group.items;
  return (
    <section className="hp-wait-group" aria-labelledby={id} data-source={group.source}>
      <h2 id={id} className="hp-wait-group-title">
        {page && !brief ? (
          <Link to={page.to} {...(page.search ? { search: page.search as never } : {})}>
            {title}
          </Link>
        ) : (
          title
        )}
        <span> · {group.count}</span>
      </h2>
      <ul className="hp-wait-list">{rows.map(row)}</ul>
      {group.count > rows.length &&
        (brief ? (
          <Button variant="secondary" size="sm" onClick={onAll} aria-label={`${t('hosted.home.showAll')}: ${title}`}>
            {t('hosted.home.showAll')} {group.count}
          </Button>
        ) : (
          page && (
            <Link to={page.to} {...(page.search ? { search: page.search as never } : {})} className="hp-wait-more">
              {t('hosted.home.showAll')} {group.count}
            </Link>
          )
        ))}
    </section>
  );
}

/** What finishing an item leaves: the next of its kind, or that it was the last one. */
export function NextOffer({ offer, onNext }: { offer: Offer; onNext: (item: WaitingItem) => void }) {
  const { t, language } = useLanguage();
  const button = useRef<HTMLButtonElement>(null);
  const nextId = offer.next?.id;
  // The finished row (or its drawer) took the focus with it: the keyboard goes on from the next one
  useEffect(() => {
    if (nextId && document.activeElement === document.body) button.current?.focus();
  }, [nextId]);
  return (
    <div className="hp-wait-next" role="status">
      {offer.next ? (
        <>
          <span>{t('hosted.waiting.done')}</span>
          <Button ref={button} size="sm" onClick={() => onNext(offer.next!)}>
            {t('hosted.waiting.next')}
          </Button>
          <span className="hp-wait-next-name" dir="auto">
            {titleOf(offer.source, offer.next, t, language)}
          </span>
        </>
      ) : (
        <span>{t('hosted.waiting.allDone')}</span>
      )}
    </div>
  );
}

export interface WaitingReading {
  data: Waiting | null | undefined;
  isPending: boolean;
  isError: boolean;
  dataUpdatedAt: number;
  refetch: () => unknown;
}

/** The page's states: grey rows, the list, the last list with its time while offline, or that it couldn't be read. */
export function WaitingStates({ list, failed, children }: { list: WaitingReading; failed: boolean; children: (data: Waiting) => ReactNode }) {
  const { t, language } = useLanguage();
  const online = useOnline();
  if (!list.data) return list.isError || !online ? <Unreachable onRetry={() => void list.refetch()} /> : <Skeleton rows={4} />;
  if (list.isError && online) return <Unreachable onRetry={() => void list.refetch()} />;
  const time = new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', numberingSystem: 'latn', ...CLOCK_24H }).format(list.dataUpdatedAt);
  return (
    <>
      {!online && (
        <p className="hp-wait-offline" role="status">
          {t('hosted.waiting.offline', { time })}
        </p>
      )}
      {failed && (
        <div className="hp-wait-failed" role="alert">
          <span>{t('hosted.emailIn.loadFailed')}</span>
          <Button variant="secondary" size="sm" onClick={() => void list.refetch()}>
            {t('hosted.papers.retry')}
          </Button>
        </div>
      )}
      {children(list.data)}
    </>
  );
}
