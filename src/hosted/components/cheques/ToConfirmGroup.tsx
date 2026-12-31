import { useMemo, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate } from '../../../lib/utils';
import { ApiError, apiErrorReason, type ChequeIntake, type HostedProfile } from '../../api/client';
import { useResolveIntake, useToConfirm } from '../../data/chequeQueries';
import { useCustomerDirectory } from '../../data/queries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { HostedTable, type Column } from '../HostedTable';
import { useToast } from '../Toast';
import { ConfirmChequeDrawer } from './ConfirmChequeDrawer';
import './cheques.css';

/**
 * MUT-1415 (AC5, ux.md §13.3): cheques that arrived by email wait at the top of Received › To clear, under To confirm.
 * Nothing counts as received until the person confirms. A confident one offers Confirm (opens the review prefilled) and
 * Dismiss; one the reader could not sort offers "Income or expense?" with Income (the review) and Expense (filed on the
 * Out side, for MUT-1424). Only the person sees it: the accountant never does.
 */
/** MUT-2542: `opened` hands the open cheque to the page, which keeps it in its address. */
export function ToConfirmGroup({ profile, writable, opened }: { profile: HostedProfile; writable: boolean; opened?: { id: string | undefined; set: (id: string | undefined) => void } }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const list = useToConfirm(profile.id, writable);
  const customers = useCustomerDirectory(profile.id);
  const { confirm, dismiss } = useResolveIntake(profile.id);
  const [picked, setPicked] = useState<ChequeIntake | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const rows = useMemo(() => (list.data ?? []).filter((i) => i.classifiedAs !== 'CHEQUE_ISSUED'), [list.data]);

  const open = opened ? (rows.find((row) => row.id === opened.id) ?? null) : picked;
  const setOpen = (row: ChequeIntake | null) => (opened ? opened.set(row?.id) : setPicked(row));

  const failed = (error: unknown) => {
    const resolved = error instanceof ApiError && ['CHEQUE_INTAKE_RESOLVED', 'VERSION_MISMATCH'].includes(apiErrorReason(error) ?? '');
    showToast(t(resolved ? 'hosted.cheques.toConfirm.resolved' : 'hosted.cheques.errors.failed'), { tone: 'error' });
    void list.refetch();
  };
  const act = async (intake: ChequeIntake, run: () => Promise<unknown>, done: string) => {
    if (busy) return;
    setBusy(intake.id);
    try {
      await run();
      showToast(t(done), { tone: 'info' });
    } catch (error) {
      failed(error);
    } finally {
      setBusy(null);
    }
  };

  const columns = useMemo<Column<ChequeIntake>[]>(
    () => [
      {
        key: 'who', phone: 'title',
        header: t('hosted.cheques.columns.client'),
        cell: (row) => (
          <>
            <span dir="auto">{(row.match.customerId ? customers.data?.get(row.match.customerId)?.name : undefined) ?? row.fields.drawerName ?? '—'}</span>
            <div className="hp-cheque-detail">
              {t('hosted.cheques.toConfirm.byEmail', { date: formatDay(row.receivedOn, language) })}
              {row.fields.number && (
                <>
                  {' · '}
                  {t('hosted.cheques.cheque')} <bdi dir="ltr">{isolate(row.fields.number)}</bdi>
                </>
              )}
            </div>
          </>
        ),
      },
      { key: 'due', phone: 'detail', header: t('hosted.cheques.fields.maturityOn'), cell: (row) => (row.fields.date ? formatDay(row.fields.date, language) : '—') },
      {
        key: 'amount', phone: 'amount',
        header: t('hosted.cheques.fields.amount'),
        numeric: true,
        cell: (row) => (row.fields.amount && row.fields.currency ? <DecimalAmount value={row.fields.amount} currency={row.fields.currency} /> : '—'),
      },
      {
        key: 'actions',
        header: <span className="sr-only">{t('hosted.cheques.columns.actions')}</span>,
        stickyEnd: true,
        cell: (row) => (
          <span className="hp-cheque-row-actions">
            {row.classifiedAs === 'UNSORTED' && <span className="hp-cheque-detail">{t('hosted.cheques.toConfirm.incomeOrExpense')}</span>}
            <Button type="button" variant="secondary" size="sm" disabled={busy !== null} onClick={() => setOpen(row)} data-testid={`cheque-confirm-${row.id}`}>
              {t(row.classifiedAs === 'UNSORTED' ? 'hosted.cheques.toConfirm.income' : 'hosted.cheques.toConfirm.confirm')}
            </Button>
            {row.classifiedAs === 'UNSORTED' && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy !== null}
                data-testid={`cheque-expense-${row.id}`}
                onClick={() => void act(row, () => confirm.mutateAsync({ intakeId: row.id, version: row.version, body: { direction: 'ISSUED' } }), 'hosted.cheques.toConfirm.filedOut')}
              >
                {t('hosted.cheques.toConfirm.expense')}
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy !== null}
              data-testid={`cheque-dismiss-${row.id}`}
              onClick={() => void act(row, () => dismiss.mutateAsync({ intakeId: row.id, version: row.version }), 'hosted.cheques.toConfirm.dismissed')}
            >
              {t('hosted.cheques.toConfirm.dismiss')}
            </Button>
          </span>
        ),
      },
    ],
    // `act` is remade each render over the same inputs; the columns need only what they read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, language, customers.data, busy],
  );

  if (!writable || rows.length === 0) return null;
  return (
    <section data-group="confirm" data-testid="to-confirm">
      {/* Under Waiting for you the section's own heading names it */}
      {!opened && (
        <h3 className="hp-cheque-group-title">
          {t('hosted.cheques.toConfirm.title')} · {rows.length}
        </h3>
      )}
      <HostedTable label={t('hosted.cheques.toConfirm.title')} columns={columns} rows={rows} rowKey={(row) => row.id} />
      {open && <ConfirmChequeDrawer key={open.id} profile={profile} intake={open} writable={writable} onClose={() => setOpen(null)} />}
    </section>
  );
}
