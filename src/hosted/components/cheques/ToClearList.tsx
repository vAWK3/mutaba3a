import { useEffect, useMemo, useRef, useState } from 'react';
import { ClosedMonthNotice } from '../ClosedMonthNotice';
import { closedMonthOf } from '../../data/closeRules';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate, isolateAmount } from '../../../lib/utils';
import { ApiError, apiErrorReason, type ChequeRow, type HostedProfile } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { useChequeChange, useToClear, useToConfirm } from '../../data/chequeQueries';
import { DecimalAmount, formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { BounceDrawer } from './BounceDrawer';
import { bankNameOfCode } from './chequeForm';
import { HostedTable, type Column } from '../HostedTable';
import { Empty, QueryView } from '../QueryView';
import { useToast } from '../Toast';
import { ToConfirmGroup } from './ToConfirmGroup';
import { accountTail, dueStanding, groupToClear, rowActions, sumsByCurrency, undoOf, type RowAction } from './toClear';
import './cheques.css';

export interface ToClearListProps {
  profileId: string;
  /** RECEIVED: Income › Received (MUT-1415). ISSUED: Expenses › To clear (MUT-1424). Same rows, same actions, other words. */
  direction: 'RECEIVED' | 'ISSUED';
  /** Today in the profile's timezone. */
  today: string;
  /** False for an accountant and on a read-only profile: the rows show, the actions do not. */
  writable: boolean;
  /** Where the list was opened from, for the usage count. */
  from: 'in' | 'out' | 'home' | 'client';
  /** A row opens what it belongs to (the payment, the bill or the expense). */
  onOpen?: (row: ChequeRow) => void;
  /** The toast's Open after a bounce or a return: the Owed (received) or the bill (issued). */
  onOpenAfter?: () => void;
  /** Received only: the open profile, so emailed cheques waiting To confirm show at the top (MUT-1483). */
  profile?: HostedProfile;
}

/**
 * MUT-1415 (epic MUT-1401, ux.md §13.3, cheques.md C2): the To clear list, shared by both directions. Rows by due date
 * in two groups, Due (today or past) then Later; each row names who the cheque is with, the cheque, its bank and the
 * account's last four digits, its due date, where it stands, and its next steps. "Cleared?" is asked only after the
 * due date and never taken for the person. A tap acts at once; a toast says what happened, with Undo for a bounce or a
 * return (the server undoes those the same day) and Open for what the bounce or return reopened.
 */
export function ToClearList({ profileId, direction, today, writable, from, onOpen, onOpenAfter, profile }: ToClearListProps) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const list = useToClear(profileId, direction);
  const change = useChequeChange(profileId);
  // Emailed cheques wait To confirm above the rest; with some there, "Nothing to clear" is not said.
  const confirmOn = direction === 'RECEIVED' && !!profile && writable;
  const waiting = (useToConfirm(profileId, confirmOn).data ?? []).filter((i) => i.classifiedAs !== 'CHEQUE_ISSUED').length > 0;
  const [busy, setBusy] = useState<string | null>(null);
  const [closedMonth, setClosedMonth] = useState<string | null>(null);
  // MUT-2216: Bounced on a received cheque asks for the bank's reason, day and fee first.
  const [bouncing, setBouncing] = useState<ChequeRow | null>(null);
  const opened = useRef(false);

  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    void trackPortal('cheques_to_clear_opened', { direction: direction === 'RECEIVED' ? 'received' : 'issued', from });
  }, [direction, from]);

  const groups = useMemo(() => groupToClear(list.data ?? [], today), [list.data, today]);
  const sums = useMemo(() => sumsByCurrency(list.data ?? []), [list.data]);
  const side = direction === 'RECEIVED' ? 'received' : 'issued';

  const failure = (error: unknown): string => {
    if (error instanceof ApiError) {
      const reason = apiErrorReason(error);
      if (error.code === 'PERIOD_CLOSED') return 'hosted.cheques.errors.periodClosed';
      if (reason === 'VERSION_MISMATCH' || reason === 'CHEQUE_STATE') return 'hosted.cheques.errors.changed';
      if (reason === 'OWED_ALREADY_PAID') return 'hosted.cheques.errors.owedPaid';
      if (error.code === 'NETWORK') return 'hosted.cheques.errors.network';
    }
    return 'hosted.cheques.errors.failed';
  };

  const run = async (row: ChequeRow, action: RowAction['action']) => {
    if (busy) return;
    setBusy(row.id);
    setClosedMonth(null);
    try {
      const result = await change.mutateAsync({ chequeId: row.id, action, version: row.version });
      void trackPortal('cheque_state_changed', { direction: side, to: result.cheque.state.toLowerCase() });
      const amount = isolateAmount(formatDecimal(row.amount, row.currency, language));
      const undo = undoOf(action);
      const open = (action === 'bounce' || action === 'return') && onOpenAfter ? { secondaryAction: { label: t('hosted.cheques.open'), onAction: onOpenAfter } } : {};
      // A returned cheque of a direct expense makes a bill due today (ADR-481); of a bill payment, reopens the bill.
      const toastKey = action === 'return' && row.opens?.kind === 'EXPENSE' ? 'returnExpense' : action;
      showToast(t(`hosted.cheques.toast.${toastKey}`, { amount, number: isolate(row.number), date: formatDay(today, language) }), {
        tone: 'info',
        ...(undo
          ? {
              motion: 'undo' as const,
              action: {
                label: t('hosted.cheques.undo'),
                onAction: () => {
                  void change
                    .mutateAsync({ chequeId: row.id, action: undo, version: result.cheque.version })
                    .then((back) => void trackPortal('cheque_state_changed', { direction: side, to: back.cheque.state.toLowerCase(), undo: true }))
                    .catch((error: unknown) => showToast(t(failure(error)), { tone: 'error' }));
                },
              },
            }
          : {}),
        ...open,
      });
    } catch (error) {
      const closed = closedMonthOf(error);
      if (closed && profile) setClosedMonth(closed);
      else showToast(t(failure(error)), { tone: 'error' });
      void list.refetch();
    } finally {
      setBusy(null);
    }
  };

  const columns = useMemo<Column<ChequeRow>[]>(
    () => [
      {
        key: 'who', phone: 'title',
        header: t(direction === 'RECEIVED' ? 'hosted.cheques.columns.client' : 'hosted.cheques.columns.supplier'),
        cell: (row) => (
          <>
            <span dir="auto">{row.counterparty?.name ?? row.drawerName ?? row.payeeName ?? '—'}</span>
            <div className="hp-cheque-detail">
              {t('hosted.cheques.cheque')} <bdi dir="ltr">{row.number}</bdi>
              {' · '}
              {bankNameOfCode(row.bankCode, language) ?? <bdi dir="ltr">{row.bankCode}</bdi>} <bdi dir="ltr">•••• {accountTail(row.account)}</bdi>
            </div>
          </>
        ),
      },
      {
        key: 'due', phone: 'detail',
        header: t('hosted.cheques.fields.maturityOn'),
        cell: (row) => {
          const standing = dueStanding(row, today);
          return (
            <>
              {formatDay(row.maturityOn, language)}
              {standing !== 'later' && (
                <div>
                  <Badge variant="warning" size="sm">
                    {t(standing === 'today' ? 'hosted.cheques.dueToday' : 'hosted.cheques.pastDue')}
                  </Badge>
                </div>
              )}
            </>
          );
        },
      },
      { key: 'state', phone: (row) => (row.state === 'BOUNCED' || row.state === 'RETURNED' ? 'detail' : 'hide'), header: t('hosted.cheques.columns.state'), cell: (row) => <Badge variant="neutral" size="sm">{t(`hosted.cheques.state.${row.state}`)}</Badge> },
      { key: 'amount', phone: 'amount', header: t('hosted.cheques.fields.amount'), numeric: true, cell: (row) => <DecimalAmount value={row.amount} currency={row.currency} /> },
      {
        key: 'actions',
        header: <span className="sr-only">{t('hosted.cheques.columns.actions')}</span>,
        stickyEnd: true,
        cell: (row) =>
          writable ? (
            <span className="hp-cheque-row-actions">
              {rowActions(row, today).map((a) => (
                <Button key={a.key} type="button" variant={a.key === 'bounce' || a.key === 'return' ? 'ghost' : 'secondary'} size="sm" disabled={busy !== null} onClick={() => (a.action === 'bounce' && direction === 'RECEIVED' ? setBouncing(row) : void run(row, a.action))} data-testid={`cheque-${a.key}-${row.id}`}>
                  {t(`hosted.cheques.action.${a.key}`)}
                </Button>
              ))}
            </span>
          ) : null,
      },
    ],
    // `run` reads the latest busy and list through closures re-made each render; the columns only need the inputs below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, language, direction, today, writable, busy],
  );

  return (
    <div className="hp-cheque-groups">
      {bouncing && <BounceDrawer profileId={profileId} row={bouncing} today={today} onClose={() => setBouncing(null)} {...(onOpenAfter ? { onOpenAfter } : {})} />}
      {closedMonth && profile && <ClosedMonthNotice month={closedMonth} profile={profile} />}
      {confirmOn && <ToConfirmGroup profile={profile} writable={writable} />}
      <QueryView queries={[list]} data={list.data} isEmpty={(rows) => rows.length === 0} empty={waiting ? null : <Empty title={t('hosted.cheques.empty')} />}>
        {() => (
          <div className="hp-cheque-groups" data-testid="to-clear">
            {groups.map((group) => (
              <section key={group.key} data-group={group.key}>
                <h3 className="hp-cheque-group-title">{t(`hosted.cheques.group.${group.key}`)}</h3>
                <HostedTable
                  label={t(`hosted.cheques.group.${group.key}`)}
                  columns={columns}
                  rows={group.rows}
                  rowKey={(row) => row.id}
                  {...(onOpen ? { onRowClick: onOpen, canOpen: (row: ChequeRow) => row.opens !== null } : {})}
                />
              </section>
            ))}
            <p className="hp-cheque-sum" data-testid="to-clear-sum">
              {sums.map((s) => isolateAmount(formatDecimal(s.amount, s.currency, language))).join(' · ')}
            </p>
          </div>
        )}
      </QueryView>
    </div>
  );
}
