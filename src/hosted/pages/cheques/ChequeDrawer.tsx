import { useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate } from '../../../lib/utils';
import type { ChequeRow, HostedProfile } from '../../api/client';
import { ClosedMonthNotice } from '../../components/ClosedMonthNotice';
import { Drawer } from '../../components/Drawer';
import { BounceDrawer } from '../../components/cheques/BounceDrawer';
import { bankNameOfCode } from '../../components/cheques/chequeForm';
import { returnFactsText } from '../../components/cheques/returnFacts';
import { accountTail, rowActions, type RowAction } from '../../components/cheques/toClear';
import { useChequeActions } from '../../components/cheques/useChequeActions';
import { useChequePhoto } from '../../data/chequeQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { filterStateOf, chequeName } from './chequesRules';

/** Where a cheque's money sits: the bill, the expense or the received payment it belongs to. */
export function chequeOpensTarget(profileId: string, opens: NonNullable<ChequeRow['opens']>) {
  if (opens.kind === 'BILL') return { to: `/p/${profileId}/expenses`, search: { view: 'bills', bill: opens.id } };
  if (opens.kind === 'EXPENSE') return { to: `/p/${profileId}/expenses`, search: { view: 'receipts', expense: opens.id } };
  return { to: `/p/${profileId}/owed`, search: { view: 'received', payment: opens.id } };
}

const ACTION_WORD: Record<RowAction['key'], string> = { deposit: 'markDeposited', clear: 'markCleared', clearAsk: 'markCleared', bounce: 'returned', return: 'returned' };

/** The list's word for a state: the four the page filters by, "Handed over" for a cheque to a supplier still out. */
export function chequeStateKey(row: Pick<ChequeRow, 'state'>): string {
  if (row.state === 'ISSUED') return 'hosted.cheques.state.ISSUED';
  return `hosted.chequesPage.state.${filterStateOf(row)}`;
}

/**
 * MUT-2549: one cheque's record: its photo, what it says, what it pays and its next steps. The steps and what they do are
 * the To clear lists' own (`rowActions`, `useChequeActions`, `BounceDrawer`); nothing about money is decided here.
 */
export function ChequeDrawer({ profile, row, today, writable, onClose, onFailed }: { profile: HostedProfile; row: ChequeRow; today: string; writable: boolean; onClose: () => void; onFailed: () => void }) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const received = row.direction === 'RECEIVED';
  const openAfter = () =>
    void navigate({ to: `/p/${profile.id}/${received ? 'owed' : 'expenses'}`, search: received ? { view: 'owed' } : { view: 'bills' } } as never);
  const { busy, closedMonth, run } = useChequeActions({ profileId: profile.id, direction: row.direction, today, profile, onOpenAfter: openAfter, onFailed });
  const [bouncing, setBouncing] = useState(false);
  const photo = useChequePhoto(profile.id, row.imageFileId);
  const facts = returnFactsText(row, language, (amount) => t('hosted.cheques.bounce.feeShown', { amount }));
  const actions = writable ? rowActions(row, today) : [];

  if (bouncing) return <BounceDrawer profileId={profile.id} row={row} today={today} onClose={() => setBouncing(false)} onOpenAfter={openAfter} />;
  return (
    <Drawer
      title={`${t('hosted.cheques.cheque')} ${isolate(row.number)}`}
      closeLabel={t('common.close')}
      onClose={onClose}
      footer={
        actions.length > 0 ? (
          <span className="hp-cheque-row-actions">
            {actions.map((a) => (
              <Button
                key={a.key}
                type="button"
                variant={a.action === 'bounce' || a.action === 'return' ? 'ghost' : 'primary'}
                disabled={busy !== null}
                data-testid={`cheque-record-${a.key}`}
                onClick={() => (a.action === 'bounce' && received ? setBouncing(true) : void run(row, a.action))}
              >
                {t(`hosted.chequesPage.${ACTION_WORD[a.key]}`)}
              </Button>
            ))}
          </span>
        ) : undefined
      }
    >
      {closedMonth && <ClosedMonthNotice month={closedMonth} profile={profile} />}
      {photo.data?.mimeType.startsWith('image/') && <img className="hp-cheque-record-photo" src={photo.data.url} alt={t('hosted.cheques.photoAlt')} />}
      <dl className="hp-facts" data-testid="cheque-record">
        <dt>{t('hosted.cheques.fields.amount')}</dt>
        <dd>
          <DecimalAmount value={row.amount} currency={row.currency} />
        </dd>
        <dt>{t(received ? 'hosted.chequesPage.from' : 'hosted.chequesPage.to')}</dt>
        <dd dir="auto">{chequeName(row)}</dd>
        <dt>{t('hosted.cheques.fields.maturityOn')}</dt>
        <dd>{formatDay(row.maturityOn, language)}</dd>
        <dt>{t('hosted.cheques.columns.state')}</dt>
        <dd>
          <Badge variant="neutral" size="sm">
            {t(chequeStateKey(row))}
          </Badge>
          {facts && <div className="hp-cheque-detail">{facts}</div>}
        </dd>
        <dt>{t('hosted.cheques.fields.bankCode')}</dt>
        <dd>
          {bankNameOfCode(row.bankCode, language) ?? <bdi dir="ltr">{row.bankCode}</bdi>} <bdi dir="ltr">•••• {accountTail(row.account)}</bdi>
        </dd>
      </dl>
      {row.opens && (
        <Button type="button" variant="secondary" data-testid="cheque-pays-open" onClick={() => void navigate(chequeOpensTarget(profile.id, row.opens!) as never)}>
          {t('hosted.cheques.pays')} {t(`hosted.chequesPage.opens.${row.opens.kind}`)}
        </Button>
      )}
    </Drawer>
  );
}
