/* eslint-disable react-refresh/only-export-components */
import { Fragment, useEffect, useRef, type ReactNode, type Ref } from 'react';
import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { ChevronIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { WaitingGroup, WaitingItem, WaitingSource } from '../../data/waitingQueries';
import { SOURCE_ICON } from './waitingIcons';
import { SOURCE_TITLE } from './waitingWords';

/** MUT-2767 (Basel's pick B): the list of sections beside the open one, on a profile and on the accountant's desk alike. */

export type SectionPage = { to: string; search?: Record<string, string> } | null;

/** One section is open at a time, so its heading has one id: focus goes there when the row or the bar it was on has gone. */
export const HEAD_ID = 'hp-wait-open';
export const focusHead = () => requestAnimationFrame(() => document.getElementById(HEAD_ID)?.focus());

/** MUT-2817: the heading over the book sections, with their total and the way to the months. */
export interface BooksHead {
  to: string;
  sources: readonly WaitingSource[];
}

export function WaitingSections({ sections, open, onPick, children, books }: { sections: readonly WaitingGroup[]; open: WaitingGroup; onPick: (source: WaitingSource) => void; children: ReactNode; books?: BooksHead }) {
  const { t } = useLanguage();
  const inBooks = books ? sections.filter((s) => books.sources.includes(s.source)) : [];
  // A closing reminder is not one of the things to finish
  const booksCount = inBooks.reduce((sum, s) => sum + (s.source === 'month_not_closed' ? 0 : s.count), 0);
  return (
    <div className="hp-wait-split">
      <nav className="hp-wait-rail" aria-label={t('hosted.nav.places.waiting')}>
        {sections.map((section) => {
          const Icon = SOURCE_ICON[section.source];
          const head = books && section === inBooks[0];
          return (
            <Fragment key={section.source}>
              {head && (
                <Link to={books.to} className="hp-wait-books">
                  <span className="hp-wait-pick-title">{t('hosted.booksCheck.g.books')}</span>
                  <span className="hp-wait-count">{booksCount}</span>
                </Link>
              )}
              <button type="button" className="hp-wait-pick press" aria-current={section.source === open.source ? 'true' : undefined} data-source={section.source} onClick={() => onPick(section.source)}>
              <Icon size={22} aria-hidden="true" />
              <span className="hp-wait-pick-title">{t(SOURCE_TITLE[section.source])}</span>
              <span className="hp-wait-count">{section.count}</span>
              </button>
            </Fragment>
          );
        })}
      </nav>
      <section className="hp-wait-pane" aria-labelledby={HEAD_ID} data-source={open.source}>
        {children}
      </section>
    </div>
  );
}

/** What a section's heading needs to mark several of its rows at once. */
export interface Bulk {
  /** How many Select all takes, and how many there are when that is fewer. */
  all: number;
  of?: number;
  /** There are pages not read yet, so no number stands beside Select all. */
  more?: boolean;
  selected: number;
  /** Everything there is, once as many are ticked as one mark takes. */
  outOf?: number;
  /** Whether every row Select all takes is ticked; `some` draws the box half filled. */
  state: 'none' | 'some' | 'all';
  onAll: () => void;
  onClear: () => void;
  action: string;
  onAct: () => void;
  busy: boolean;
  /** In place of the action: the question that names the number first. */
  confirm?: ReactNode;
}

export interface SectionHeadProps {
  source: WaitingSource;
  count: number;
  page?: SectionPage;
  bulk?: Bulk | null;
  actRef?: Ref<HTMLButtonElement>;
  /** Under the heading: what stopped the last mark. */
  children?: ReactNode;
}

/** The open section's heading. With rows ticked it is also where they are marked together. */
export function SectionHead({ source, count, page = null, bulk = null, actRef, children }: SectionHeadProps) {
  const { t } = useLanguage();
  const tp = useTp();
  const Icon = SOURCE_ICON[source];
  const title = t(SOURCE_TITLE[source]);
  const marking = bulk !== null && bulk.selected > 0;
  return (
    <div className="hp-wait-head" data-marking={marking ? 'true' : undefined}>
      <h2 id={HEAD_ID} className="hp-wait-title" tabIndex={-1}>
        <Icon size={26} aria-hidden="true" />
        {page && bulk ? (
          <Link to={page.to} {...(page.search ? { search: page.search as never } : {})}>
            {title}
            <ChevronIcon size={16} className="hp-wait-chevron" aria-hidden="true" />
          </Link>
        ) : (
          <span>{title}</span>
        )}
        <span className="hp-wait-count">{count}</span>
      </h2>
      {page && !bulk && (
        <Link to={page.to} {...(page.search ? { search: page.search as never } : {})} className="btn btn-secondary btn-md hp-wait-head-end" aria-label={`${t('hosted.waiting.action.OPEN')}: ${title}`}>
          {t('hosted.waiting.action.OPEN')}
        </Link>
      )}
      {bulk && (
        <div className="hp-wait-bulk">
          <SelectAll bulk={bulk} />
          <span role="status" className={marking ? undefined : 'sr-only'}>
            {marking ? (bulk.outOf !== undefined ? t('hosted.linkedDocs.dropCount', { n: bulk.selected, total: bulk.outOf }) : tp('hosted.documentsDue.selected', bulk.selected)) : ''}
          </span>
          {marking &&
            (bulk.confirm ?? (
              <>
                <Button variant="ghost" onClick={bulk.onClear} disabled={bulk.busy}>
                  {t('hosted.documentsDue.clear')}
                </Button>
                <Button ref={actRef} onClick={bulk.onAct} isLoading={bulk.busy} keepLabelWhileLoading>
                  {bulk.action}
                </Button>
              </>
            ))}
        </div>
      )}
      {children}
    </div>
  );
}

export function SelectAll({ bulk }: { bulk: Pick<Bulk, 'all' | 'of' | 'more' | 'state' | 'onAll' | 'busy'> }) {
  const { t } = useLanguage();
  const box = useRef<HTMLInputElement>(null);
  const some = bulk.state === 'some';
  useEffect(() => {
    if (box.current) box.current.indeterminate = some;
  }, [some]);
  if (bulk.all === 0) return null;
  return (
    <label className="hp-wait-all">
      <input ref={box} type="checkbox" checked={bulk.state === 'all'} onChange={bulk.onAll} disabled={bulk.busy} />
      <span>
        {t('hosted.statements.select.all')}
        {!bulk.more && ` · ${bulk.of === undefined ? bulk.all : t('hosted.linkedDocs.dropCount', { n: bulk.all, total: bulk.of })}`}
      </span>
    </label>
  );
}

/** A section whose rows open one by one: its heading, the rows read, and the way to the rest. */
export function PlainSection({ group, page = null, row }: { group: WaitingGroup; page?: SectionPage; row: (item: WaitingItem) => ReactNode }) {
  const { t } = useLanguage();
  return (
    <>
      <SectionHead source={group.source} count={group.count} page={page} />
      <ul className="hp-wait-list">{group.items.map(row)}</ul>
      {group.count > group.items.length && page && (
        <Link to={page.to} {...(page.search ? { search: page.search as never } : {})} className="hp-wait-more">
          {t('hosted.home.showAll')} {group.count}
        </Link>
      )}
    </>
  );
}
