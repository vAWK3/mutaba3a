/* eslint-disable react-refresh/only-export-components */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { ErrorIcon, GridIcon, NeedsReviewIcon, StatementIcon, TableIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { StatementListItem } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { InPlaceConfirm } from '../../components/InPlaceConfirm';
import { useDeleteStatement, useOpenStatementFile, useStatementThumbnail } from '../../data/bankStatementQueries';
import { formatDay } from '../../format/dates';
import { DecimalAmount } from '../../format/DecimalAmount';
import { minorStringToDecimal } from '../../format/minor';
import { attentionOf, issuedOf, readStatementView, writeStatementView, type StatementView } from './statementList';
import { HostedTable, type Column } from '../../components/HostedTable';
import { statementPath, toMatchOf } from './statementsPlace';

/**
 * MUT-1496 (epic MUT-1493, ADR-510): the statements archive. A table (Issued · Period · Account · Total) or a grid of
 * first-page cards, one per statement, each with Open file and Delete; a small thumbnail opens a preview drawer. No status
 * column: a mark shows only when a statement is reading, failed or has rows to decide (Basel, 2026-12-11).
 */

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

export function useAccountTitle() {
  const { t } = useLanguage();
  return (item: StatementListItem) =>
    item.kind === 'card' && item.accountTail
      ? t('hosted.statements.kindCard', { last4: item.accountTail })
      : item.kind === 'bank' && item.accountTail
        ? t('hosted.statements.kindBank', { last4: item.accountTail })
        : t('hosted.statements.untitled');
}

/** The mark for a statement that needs attention; nothing for a confirmed one. */
export function StatementMark({ item, place = false }: { item: StatementListItem; place?: boolean }) {
  const { t } = useLanguage();
  const tp = useTp();
  const attention = attentionOf(item);
  if (attention === 'reading') {
    return (
      <span className="hp-stmt-reading">
        <BrandLoader size={24} delay={0} />
        {item.pagesTotal ? t('hosted.statements.pages', { done: item.pagesDone, total: item.pagesTotal }) : t('hosted.statements.reading')}
      </span>
    );
  }
  if (attention === 'failed') {
    return (
      <Badge variant="error" size="sm">
        <ErrorIcon className="hp-stmt-mark-icon" aria-hidden="true" /> {t('hosted.statements.failed')}
      </Badge>
    );
  }
  // MUT-2550: in the Statements place a statement says whether its rows have their records.
  if (place && item.status === 'CONFIRMED') {
    return (
      <Badge variant="success" size="sm">
        {t('hosted.statementsPlace.matched')}
      </Badge>
    );
  }
  if (attention === 'review') {
    return (
      <Badge variant="warning" size="sm">
        <NeedsReviewIcon className="hp-stmt-mark-icon" aria-hidden="true" /> {place ? tp('hosted.statementsPlace.countToMatch', toMatchOf(item) ?? 0) : tp('hosted.statements.rowsToReview', item.rows ?? 0)}
      </Badge>
    );
  }
  return null;
}

function Period({ item }: { item: StatementListItem }) {
  const { language } = useLanguage();
  if (!item.periodFrom || !item.periodTo) return <>—</>;
  return (
    <bdi>
      {formatDay(item.periodFrom, language)} – {formatDay(item.periodTo, language)}
    </bdi>
  );
}

function Total({ item }: { item: StatementListItem }) {
  if (item.total === null || item.currency === null) return <>—</>;
  return <DecimalAmount value={minorStringToDecimal(item.total, item.currency, item.total.startsWith('-'))} currency={item.currency} />;
}

/** The first page as a small image, fetched when it scrolls into view; a plain tile when the statement has none to show. */
export function StatementThumb({ profileId, item, large = false }: { profileId: string; item: StatementListItem; large?: boolean }) {
  const [ref, seen] = useSeen<HTMLSpanElement>();
  const thumb = useStatementThumbnail(profileId, item.id, seen && item.hasFile);
  const retried = useRef(false);
  return (
    <span ref={ref} className={`hp-stmt-thumb${large ? ' hp-stmt-thumb-large' : ''}`} data-testid="statement-thumb">
      {thumb.data ? (
        <img
          src={thumb.data.url}
          alt=""
          loading="lazy"
          onError={() => {
            // An expired link: one more, then the plain tile.
            if (retried.current) return;
            retried.current = true;
            void thumb.refetch();
          }}
        />
      ) : (
        <StatementIcon className="hp-stmt-thumb-plain" aria-hidden="true" />
      )}
    </span>
  );
}

interface ActionsProps {
  profileId: string;
  item: StatementListItem;
  writable: boolean;
  /** The row asks before it deletes: the caller swaps the actions for the confirm. */
  onAskDelete: (id: string) => void;
}

function RowActions({ profileId, item, writable, onAskDelete }: ActionsProps) {
  const { t } = useLanguage();
  const open = useOpenStatementFile(profileId);
  return (
    <span className="hp-stmt-row-actions">
      {item.hasFile && (
        <Button
          variant="ghost"
          size="sm"
          isLoading={open.isPending}
          onClick={() => {
            void trackPortal('statement_file_opened', { place: 'row' });
            open.mutate(item.id);
          }}
        >
          {t('hosted.statements.openFile')}
        </Button>
      )}
      {writable && (
        <Button variant="ghost" size="sm" onClick={() => onAskDelete(item.id)}>
          {t('hosted.statements.delete')}
        </Button>
      )}
      {open.isError && <span role="alert" className="hp-stmt-sub">{t('hosted.statements.openFailed')}</span>}
    </span>
  );
}

/** One statement's delete confirm, in place of its actions (DESIGN.md › Destructive confirm). */
function DeleteConfirm({ profileId, id, source, onDone }: { profileId: string; id: string; source: 'list' | 'drawer'; onDone: () => void }) {
  const { t } = useLanguage();
  const del = useDeleteStatement(profileId);
  return (
    <InPlaceConfirm
      appearance="row"
      message={t('hosted.statements.deleteConfirm')}
      cancelLabel={t('hosted.statements.cancel')}
      confirmLabel={t('hosted.statements.delete')}
      busy={del.isPending}
      onCancel={onDone}
      onConfirm={() =>
        del.mutate(id, {
          onSuccess: () => {
            void trackPortal('statement_deleted', { source });
            onDone();
          },
        })
      }
    >
      {del.isError && <p role="alert">{t('hosted.statements.deleteFailed')}</p>}
    </InPlaceConfirm>
  );
}

export interface StatementsArchiveProps {
  profileId: string;
  items: StatementListItem[];
  writable: boolean;
  /** MUT-2550: inside the Statements place: its addresses and its matched / to match marks. */
  place?: boolean;
}

export function StatementsArchive({ profileId, items, writable, place = false }: StatementsArchiveProps) {
  const { t } = useLanguage();
  const [view, setView] = useState<StatementView>(readStatementView);
  const [asking, setAsking] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const preview = items.find((item) => item.id === previewId) ?? null;

  const choose = (next: StatementView) => {
    setView(next);
    writeStatementView(next);
    void trackPortal('statement_view_changed', { view: next });
  };
  const openPreview = (id: string) => {
    void trackPortal('statement_preview_opened', {});
    setPreviewId(id);
  };

  return (
    <>
      <div className="hp-stmt-toolbar">
        <SegmentedControl
          ariaLabel={t('hosted.statements.viewLabel')}
          value={view}
          onChange={choose}
          options={[
            { value: 'table', label: t('hosted.statements.table'), icon: <TableIcon aria-hidden="true" /> },
            { value: 'grid', label: t('hosted.statements.grid'), icon: <GridIcon aria-hidden="true" /> },
          ]}
        />
      </div>
      {view === 'table' ? (
        <StatementsTable place={place} profileId={profileId} items={items} writable={writable} asking={asking} setAsking={setAsking} onPreview={openPreview} />
      ) : (
        <StatementsGrid place={place} profileId={profileId} items={items} writable={writable} asking={asking} setAsking={setAsking} onPreview={openPreview} />
      )}
      {preview && <StatementPreview place={place} profileId={profileId} item={preview} writable={writable} onClose={() => setPreviewId(null)} />}
    </>
  );
}

interface ViewProps {
  profileId: string;
  items: StatementListItem[];
  writable: boolean;
  asking: string | null;
  setAsking: (id: string | null) => void;
  onPreview: (id: string) => void;
  place: boolean;
}

function StatementsTable({ profileId, items, writable, asking, setAsking, onPreview, place }: ViewProps) {
  const { t, language } = useLanguage();
  const title = useAccountTitle();
  const columns = useMemo<Column<StatementListItem>[]>(
    () => [
      {
        key: 'issued', phone: 'detail',
        header: t('hosted.statements.issued'),
        cell: (item) => (
          <span className="hp-stmt-issued">
            <button type="button" className="hp-stmt-thumb-button press" aria-label={t('hosted.statements.preview')} onClick={() => onPreview(item.id)}>
              <StatementThumb profileId={profileId} item={item} />
            </button>
            <Link to={statementPath(profileId, item.id, place)} className="hp-stmt-link">
              {formatDay(issuedOf(item), language)}
            </Link>
          </span>
        ),
      },
      { key: 'period', phone: 'detail', header: t('hosted.statements.period'), cell: (item) => <Period item={item} /> },
      {
        key: 'account', phone: 'title',
        header: t('hosted.statements.account'),
        cell: (item) => (
          <span className="hp-stmt-account">
            <bdi>{title(item)}</bdi>
            <StatementMark item={item} place={place} />
          </span>
        ),
      },
      { key: 'total', phone: 'amount', header: t('hosted.statements.total'), numeric: true, cell: (item) => <Total item={item} /> },
      {
        key: 'actions',
        header: <span className="sr-only">{t('hosted.statements.listLabel')}</span>,
        stickyEnd: true,
        cell: (item) =>
          asking === item.id ? <DeleteConfirm profileId={profileId} id={item.id} source="list" onDone={() => setAsking(null)} /> : <RowActions profileId={profileId} item={item} writable={writable} onAskDelete={setAsking} />,
      },
    ],
    [t, language, profileId, title, writable, asking, setAsking, onPreview, place],
  );
  return <HostedTable columns={columns} rows={items} rowKey={(item) => item.id} label={t('hosted.statements.listLabel')} />;
}

function StatementsGrid({ profileId, items, writable, asking, setAsking, onPreview, place }: ViewProps) {
  const { t, language } = useLanguage();
  const title = useAccountTitle();
  return (
    <ul className="hp-stmt-grid" aria-label={t('hosted.statements.listLabel')}>
      {items.map((item) => (
        <li key={item.id} className="hp-stmt-card">
          <button type="button" className="hp-stmt-card-thumb press" aria-label={t('hosted.statements.preview')} onClick={() => onPreview(item.id)}>
            <StatementThumb profileId={profileId} item={item} large />
          </button>
          <div className="hp-stmt-card-body">
            <Link to={statementPath(profileId, item.id, place)} className="hp-stmt-link">
              <bdi className="hp-stmt-title">{title(item)}</bdi>
              <span className="hp-stmt-sub">{formatDay(issuedOf(item), language)}</span>
            </Link>
            <StatementMark item={item} place={place} />
            <span className="hp-stmt-sub">
              <Period item={item} />
            </span>
            <span className="hp-stmt-card-total">
              <Total item={item} />
            </span>
          </div>
          {asking === item.id ? <DeleteConfirm profileId={profileId} id={item.id} source="list" onDone={() => setAsking(null)} /> : <RowActions profileId={profileId} item={item} writable={writable} onAskDelete={setAsking} />}
        </li>
      ))}
    </ul>
  );
}

/** The preview drawer (drawer-first): a larger first page, the facts, and the actions. */
function StatementPreview({ profileId, item, writable, place, onClose }: { profileId: string; item: StatementListItem; writable: boolean; place: boolean; onClose: () => void }) {
  const { t, language } = useLanguage();
  const title = useAccountTitle();
  const open = useOpenStatementFile(profileId);
  const [asking, setAsking] = useState(false);
  return (
    <Drawer title={title(item)} icon={<StatementIcon aria-hidden="true" />} onClose={onClose} closeLabel={t('common.close')}>
      <div className="hp-stmt-preview">
        <StatementThumb profileId={profileId} item={item} large />
        <dl className="hp-stmt-facts">
          <dt>{t('hosted.statements.issued')}</dt>
          <dd>{formatDay(issuedOf(item), language)}</dd>
          <dt>{t('hosted.statements.period')}</dt>
          <dd>
            <Period item={item} />
          </dd>
          <dt>{t('hosted.statements.total')}</dt>
          <dd>
            <Total item={item} />
          </dd>
        </dl>
        <StatementMark item={item} place={place} />
        {!item.hasFile && <p className="hp-stmt-sub">{t('hosted.statements.noFile')}</p>}
        <div className="hp-stmt-preview-actions">
          <Link to={statementPath(profileId, item.id, place)} className="btn btn-primary btn-md">
            {t('hosted.statements.openStatement')}
          </Link>
          {item.hasFile && (
            <Button
              variant="secondary"
              isLoading={open.isPending}
              onClick={() => {
                void trackPortal('statement_file_opened', { place: 'drawer' });
                open.mutate(item.id);
              }}
            >
              {t('hosted.statements.openFile')}
            </Button>
          )}
          {writable && !asking && (
            <Button variant="ghost" onClick={() => setAsking(true)}>
              {t('hosted.statements.delete')}
            </Button>
          )}
        </div>
        {asking && (
          <DeleteConfirm
            profileId={profileId}
            id={item.id}
            source="drawer"
            onDone={() => {
              setAsking(false);
              onClose();
            }}
          />
        )}
      </div>
    </Drawer>
  );
}
