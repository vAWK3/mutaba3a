import { useRef, useState, type DragEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { PlanLimitNotice } from '../../components/PlanLimitNotice';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useStatementList, useStatementsAvailability } from '../../data/bankStatementQueries';
import { useOnline } from '../../data/useOnline';
import { useStatementUpload } from '../../data/useStatementUpload';
import { formatDay } from '../../format/dates';
import type { StatementListItem } from '../../api/client';
import { useProfile, useWriteGate } from '../../session/me';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { PageHeader } from '../views/shared';
import { canWriteStatements } from './rules';
import './statements.css';

/**
 * Spent › Statements (MUT-793 F1, F2): drop a PDF, follow it while it is read, and the list of statements with their
 * status and the day each is deleted (ux.md U9). The tab exists only where the server has statements on.
 */

const SKELETON_ROWS = 3;

export function StatementsPage() {
  const profile = useProfile();
  const { t } = useLanguage();
  const { availability } = useStatementsAvailability(profile.id);
  return (
    <>
      <PageHeader help="statements" title={t('hosted.destinations.expenses')} />
      <ExpensesNav active={null} />
      {availability === 'checking' && <Skeleton rows={SKELETON_ROWS} />}
      {availability === 'off' && <Empty title={t('hosted.receipts.unavailable.title')} />}
      {availability === 'on' && <StatementsBody />}
    </>
  );
}

function StatementsBody() {
  const profile = useProfile();
  const { t } = useLanguage();
  const list = useStatementList(profile.id);
  const { writable: gateOpen } = useWriteGate();
  const writable = canWriteStatements(profile, gateOpen);
  const online = useOnline();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const { onFiles, uploading, planLimit, byHand, continueWithGift, acceptingGift } = useStatementUpload(profile.id);
  const disabled = !writable || !online || uploading;

  const take = (files: File[]) => {
    if (files.length > 0) void onFiles(files);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    if (!disabled) take(Array.from(event.dataTransfer.files));
  };

  return (
    <>
      {planLimit && <PlanLimitNotice limit={planLimit} onByHand={byHand} onContinue={continueWithGift} continuing={acceptingGift} />}
      {writable && (
        <div
          className={`hp-home-drop hp-stmt-drop${over ? ' hp-home-drop-over' : ''}`}
          data-testid="statement-drop"
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <strong>{t('hosted.statements.drop')}</strong>
          <span>{online ? t('hosted.statements.dropHint') : t('hosted.statements.offline')}</span>
          <Button variant="primary" size="sm" onClick={() => inputRef.current?.click()} disabled={disabled}>
            {t(uploading ? 'hosted.statements.uploading' : 'hosted.statements.chooseFile')}
          </Button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="application/pdf,.pdf"
            hidden
            data-testid="statement-input"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = '';
              take(files);
            }}
          />
        </div>
      )}
      <QueryView
        queries={[list]}
        data={list.data}
        loading={<Skeleton rows={SKELETON_ROWS} />}
        isEmpty={(items) => items.length === 0}
        empty={<></>}
      >
        {(items) => (
          <ul className="hp-stmt-list" aria-label={t('hosted.statements.listLabel')}>
            {items.map((item) => (
              <StatementRow key={item.id} item={item} profileId={profile.id} />
            ))}
          </ul>
        )}
      </QueryView>
    </>
  );
}

function StatementRow({ item, profileId }: { item: StatementListItem; profileId: string }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const title =
    item.kind === 'card' && item.accountTail
      ? t('hosted.statements.kindCard', { last4: item.accountTail })
      : item.kind === 'bank' && item.accountTail
        ? t('hosted.statements.kindBank', { last4: item.accountTail })
        : t('hosted.statements.untitled');
  const status =
    item.status === 'PENDING' ? (
      <span className="hp-stmt-reading">
        <BrandLoader size={24} delay={0} />
        {item.pagesTotal ? t('hosted.statements.pages', { done: item.pagesDone, total: item.pagesTotal }) : t('hosted.statements.reading')}
      </span>
    ) : item.status === 'FAILED' ? (
      <Badge variant="error" size="sm">
        {t('hosted.statements.failed')}
      </Badge>
    ) : item.status === 'CONFIRMED' ? (
      <Badge variant="success" size="sm">
        {t('hosted.statements.confirmed')}
      </Badge>
    ) : (
      <Badge variant="warning" size="sm">
        {tp('hosted.statements.rowsToReview', item.rows ?? 0)}
      </Badge>
    );
  return (
    <li className="hp-stmt-item">
      <Link to={`/p/${profileId}/expenses/statements/${item.id}`} className="hp-stmt-link">
        <bdi className="hp-stmt-title">{title}</bdi>
        {item.statementDate && <span className="hp-stmt-sub">{formatDay(item.statementDate, language)}</span>}
      </Link>
      {status}
      {/* ADR-510: a confirmed statement has no deletion date (MUT-1495). */}
      {item.expiresAt && <span className="hp-stmt-sub">{t('hosted.statements.deletesOn', { date: formatDay(item.expiresAt.slice(0, 10), language) })}</span>}
    </li>
  );
}
