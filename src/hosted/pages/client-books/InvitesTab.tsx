import { useMemo, useState } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ApiError, type AccountantInviteRow } from '../../api/client';
import { AccountantPlanOffer } from '../../components/AccountantPlanOffer';
import { HostedTable, type Column } from '../../components/HostedTable';
import { QueryView, Skeleton } from '../../components/QueryView';
import { useToast } from '../../components/Toast';
import { invitesOf, useAnswerOwnerInvite, useCancelRequest, useDeskInvites, useResendRequest, useSendRequest } from '../../data/accountantRequestQueries';
import { useOnline } from '../../data/useOnline';
import { formatInstantTime } from '../../format/dates';
import { isolate, shortDay } from '../sharing/sharingRules';
import { actionOf, filterInvites, INVITE_FILTERS, inviteCounts, retryAfterOf, shownInvites, sortInvites, type InviteFilter } from './invitesRules';

/**
 * MUT-2002 (MUT-1425 R2, wireframe B): the desk's «الدعوات» tab. One table of both directions: who, which way and when, the
 * state in words (a chip only for declined and expired), and the row's one action: Accept and Decline on an invite
 * waiting for the accountant, Cancel invite (and Send again after three days) on one the accountant sent, Send again on
 * an expired one. Filters All · For you · Sent. `openId` is the mail link's row (`?invite=<id>`), shown open.
 */
export function InvitesTab({ filter, onFilter, approved, openId, onSend }: { filter: InviteFilter; onFilter: (filter: InviteFilter) => void; approved: boolean; openId?: string; onSend: () => void }) {
  const { t, language } = useLanguage();
  const invites = useDeskInvites(true);
  const online = useOnline();
  const showToast = useToast();
  const cancel = useCancelRequest();
  const resend = useResendRequest();
  const send = useSendRequest();
  const answer = useAnswerOwnerInvite();
  const [planPrompt, setPlanPrompt] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [now] = useState(() => new Date());

  const all = useMemo(() => shownInvites(invitesOf(invites.data?.pages)), [invites.data]);
  const counts = inviteCounts(all);
  const rows = useMemo(() => sortInvites(filterInvites(all, filter)), [all, filter]);

  const fail = (error: unknown) => {
    const wait = retryAfterOf(error);
    showToast(wait === null ? t('hosted.desk.errors.failed') : t('hosted.invites.errors.limitedUntil', { date: formatInstantTime(new Date(Date.now() + wait * 1000).toISOString(), language) }), { tone: 'error' });
  };

  const run = async (row: AccountantInviteRow, work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(row.id);
    try {
      await work();
    } catch (error) {
      if (error instanceof ApiError && error.status === 402 && (error.code as string) === 'ACCOUNTANT_PLAN_REQUIRED') setPlanPrompt(true);
      // A row someone else answered meanwhile: the list is read again (by the mutation's settle) and says so.
      else if (!(error instanceof ApiError && (error.status === 404 || error.status === 409))) fail(error);
    } finally {
      setBusy(null);
    }
  };

  const onAnswer = (row: AccountantInviteRow, choice: 'accept' | 'decline') =>
    run(row, async () => {
      await answer.mutateAsync({ id: row.id, answer: choice });
      void trackPortal('accountant_invite_answered', { answer: choice === 'accept' ? 'accepted' : 'declined', where: 'desk' });
    });
  const onCancel = (row: AccountantInviteRow) =>
    run(row, async () => {
      await cancel.mutateAsync(row.id);
      showToast(t('hosted.invites.cancelled'), { tone: 'info' });
    });
  const onResend = (row: AccountantInviteRow) =>
    run(row, async () => {
      await resend.mutateAsync(row.id);
      void trackPortal('accountant_request_sent', { resend: true });
    });
  // A declined request cannot be resent (the server answers 404): after the cool-off it is a new request to the same address.
  const onAsk = (row: AccountantInviteRow) =>
    run(row, async () => {
      await send.mutateAsync({ email: row.email, idempotencyKey: crypto.randomUUID() });
      void trackPortal('accountant_request_sent', { resend: true });
    });

  const columns = useMemo<Column<AccountantInviteRow>[]>(
    () => [
      {
        key: 'who', phone: 'title',
        header: t('hosted.invites.cols.client'),
        cell: (row) => (
          <>
            <bdi dir="auto">{row.name}</bdi>
            <div className="hp-muted">
              <bdi dir="auto">{row.profileNames[0] ? `«${row.profileNames[0]}» · ${row.email}` : row.email}</bdi>
            </div>
          </>
        ),
      },
      {
        key: 'date', phone: 'detail',
        header: t('hosted.invites.cols.date'),
        cell: (row) => t(row.direction === 'incoming' ? 'hosted.invites.dir.in' : 'hosted.invites.dir.out', { date: formatInstantTime(row.createdAt, language) }),
      },
      {
        key: 'state', phone: (row) => (row.status === 'accepted' ? 'hide' : 'detail'),
        header: t('hosted.invites.cols.status'),
        cell: (row) => <StateCell row={row} />,
      },
      {
        key: 'action',
        header: <span className="sr-only">{t('hosted.invites.cols.status')}</span>,
        stickyEnd: true,
        cell: (row) => <ActionCell row={row} now={now} busy={busy === row.id} disabled={!online || busy !== null} onAnswer={onAnswer} onCancel={onCancel} onResend={onResend} onAsk={onAsk} />,
      },
    ],
    // The handlers close over mutation objects that change identity each render; the table rebuilds with the rows and busy state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, language, now, busy, online],
  );

  return (
    <section className="hp-desk-invites" aria-label={t('hosted.invites.tab')}>
      {planPrompt && (
        <section className="hp-card hp-plan-prompt">
          <AccountantPlanOffer returnPath="/client-books?view=invites" place="client_books" />
        </section>
      )}
      {all.length > 0 && (
        <div className="hp-desk-chips" role="group" aria-label={t('hosted.desk.filters.label')}>
          {INVITE_FILTERS.map((key) => (
            <button key={key} type="button" className="hp-chip" aria-pressed={filter === key} onClick={() => onFilter(key)}>
              {t(`hosted.invites.filters.${key}`)} <span className="hp-chip-count">{counts[key]}</span>
            </button>
          ))}
        </div>
      )}
      <QueryView
        queries={[invites]}
        data={invites.data ? rows : undefined}
        loading={<Skeleton rows={3} />}
        isEmpty={(items) => items.length === 0}
        empty={
          <div className="hp-empty">
            <h2>{t('hosted.invites.empty')}</h2>
            {approved && filter === 'all' && (
              <Button type="button" onClick={onSend}>
                {t('hosted.invites.send')}
              </Button>
            )}
          </div>
        }
      >
        {(items) => (
          <>
            <HostedTable columns={columns} rows={items} rowKey={(row) => `${row.direction}:${row.id}`} label={t('hosted.invites.tab')} rowClassName={(row) => (row.id === openId ? 'hp-row-open' : undefined)} />
            {invites.hasNextPage && (
              <Button type="button" variant="ghost" onClick={() => void invites.fetchNextPage()} isLoading={invites.isFetchingNextPage}>
                {t('hosted.states.showMore')}
              </Button>
            )}
          </>
        )}
      </QueryView>
    </section>
  );
}

/** Pending and accepted are plain muted words; declined and expired are chips (a state only when it is a problem). */
function StateCell({ row }: { row: AccountantInviteRow }) {
  const { t, language } = useLanguage();
  if (row.status === 'pending') return <span className="hp-muted">{t('hosted.invites.state.pending')} · {t('hosted.invites.state.ends', { date: shortDay(row.expiresAt, language) })}</span>;
  if (row.status === 'accepted') return <span className="hp-muted">{t('hosted.invites.state.accepted', { date: shortDay(row.respondedAt ?? row.createdAt, language) })}</span>;
  return (
    <>
      <Badge variant="warning" size="sm">
        {t(row.status === 'declined' ? 'hosted.invites.state.declined' : 'hosted.invites.state.expired')}
      </Badge>
      {row.respondedAt && <span className="hp-muted"> {shortDay(row.respondedAt, language)}</span>}
    </>
  );
}

interface ActionProps {
  row: AccountantInviteRow;
  now: Date;
  busy: boolean;
  disabled: boolean;
  onAnswer: (row: AccountantInviteRow, choice: 'accept' | 'decline') => void;
  onCancel: (row: AccountantInviteRow) => void;
  onResend: (row: AccountantInviteRow) => void;
  onAsk: (row: AccountantInviteRow) => void;
}

function ActionCell({ row, now, busy, disabled, onAnswer, onCancel, onResend, onAsk }: ActionProps) {
  const { t, language } = useLanguage();
  const action = actionOf(row, now);
  const aria = (key: string) => t('hosted.invites.actions.aria', { action: t(key), name: isolate(row.name) });
  switch (action.kind) {
    case 'answer':
      return (
        <span className="hp-row-actions">
          <Button type="button" size="sm" variant="secondary" disabled={disabled} aria-label={aria('hosted.invites.actions.decline')} onClick={() => onAnswer(row, 'decline')}>
            {t('hosted.invites.actions.decline')}
          </Button>
          <Button type="button" size="sm" disabled={disabled} isLoading={busy} aria-label={aria('hosted.invites.actions.accept')} onClick={() => onAnswer(row, 'accept')}>
            {t('hosted.invites.actions.accept')}
          </Button>
        </span>
      );
    case 'cancel':
      return (
        <span className="hp-row-actions">
          <Button type="button" size="sm" variant="ghost" disabled={disabled} aria-label={aria('hosted.invites.actions.cancel')} onClick={() => onCancel(row)}>
            {t('hosted.invites.actions.cancel')}
          </Button>
          {action.resendable && (
            <Button type="button" size="sm" variant="secondary" disabled={disabled} aria-label={aria('hosted.invites.actions.again')} onClick={() => onResend(row)}>
              {t('hosted.invites.actions.again')}
            </Button>
          )}
        </span>
      );
    case 'resend':
      return (
        <Button type="button" size="sm" variant="secondary" disabled={disabled} isLoading={busy} aria-label={aria('hosted.invites.actions.again')} onClick={() => onResend(row)}>
          {t('hosted.invites.actions.again')}
        </Button>
      );
    case 'again':
      return (
        <Button type="button" size="sm" variant="secondary" disabled={disabled} isLoading={busy} aria-label={aria('hosted.invites.actions.again')} onClick={() => onAsk(row)}>
          {t('hosted.invites.actions.again')}
        </Button>
      );
    case 'wait':
      return (
        <Button type="button" size="sm" variant="secondary" disabled>
          {t('hosted.invites.state.coolOff', { date: shortDay(action.until.toISOString(), language) })}
        </Button>
      );
    default:
      return null;
  }
}
