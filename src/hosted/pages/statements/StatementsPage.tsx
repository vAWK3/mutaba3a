import { useRef, useState, type DragEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { PlanLimitNotice } from '../../components/PlanLimitNotice';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { useStatementList, useStatementsAvailability } from '../../data/bankStatementQueries';
import { useOnline } from '../../data/useOnline';
import { useStatementUpload } from '../../data/useStatementUpload';
import { useProfile, useWriteGate } from '../../session/me';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { PageHeader } from '../views/shared';
import { StatementsArchive } from './StatementsArchive';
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
        {(items) => <StatementsArchive profileId={profile.id} items={items} writable={writable} />}
      </QueryView>
    </>
  );
}
