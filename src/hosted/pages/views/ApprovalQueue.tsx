import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { ApiError, type Expense, type HostedProfile } from '../../api/client';
import { ErrorIcon } from '../../../components/icons/generated';
import { ClosedMonthNotice } from '../../components/ClosedMonthNotice';
import { closedMonthOf } from '../../data/closeRules';
import { Empty, QueryView } from '../../components/QueryView';
import { ExpenseDrawer } from '../../components/ExpenseDrawer';
import { useApproveExpenses, useDecideExpense, usePendingExpenses } from '../../data/approvalQueries';
import { useMembers } from '../../data/memberQueries';
import { mayApproveExpenses } from '../../data/roleAccess';
import { DecimalAmount } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { useProfile, useWriteGate } from '../../session/me';
import { ExpensesNav } from '../expenses/ExpensesNav';
import { focusHead, type Bulk } from '../waiting/WaitingSections';
import { PageHeader } from './shared';

/**
 * MUT-307 (firm-books §5, DR8, DR11, ux §3.2): Spent › To approve. One row per waiting expense, oldest first: what,
 * who, date, amount, Approve / Reject. Reject opens a reason field in the row (required). After a decision, focus
 * moves to the next row's Approve and a live region says how many are left. No bulk approve (DR11). At 375 px the rows
 * stack with full-width 44 px buttons (hosted.css `.hp-approval-*`).
 */
export function ApprovalQueuePage() {
  const profile = useProfile();
  if (!mayApproveExpenses(profile)) return <Navigate to={`/p/${profile.id}/expenses`} replace />;
  return <ApprovalQueue profile={profile} />;
}

/**
 * MUT-2542: under Waiting for you's Approve (`embedded`): the same queue without a page header, and a row's name opens
 * the expense with its receipt, where it is approved or sent back too.
 */
export function ApprovalQueue({ profile, embedded = false, open, setOpen, head }: { profile: HostedProfile; embedded?: boolean; open?: string | undefined; setOpen?: (expenseId: string | undefined) => void; head?: (bulk: Bulk | null) => ReactNode }) {
  const { t } = useLanguage();
  const tp = useTp();
  const { writable } = useWriteGate();
  const queue = usePendingExpenses(profile.id, true);
  const members = useMembers(profile.id);
  const decide = useDecideExpense(profile.id);
  const approveAll = useApproveExpenses(profile.id);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [announce, setAnnounce] = useState('');
  const [refreshed, setRefreshed] = useState(false);
  // MUT-312 (O6, DR4): a decision on a row dated in a closed month is refused; the queue names the month.
  const [closed, setClosed] = useState<string | null>(null);
  const approveButtons = useRef(new Map<string, HTMLButtonElement>());
  const heading = useRef<HTMLHeadingElement | null>(null);

  const names = useMemo(() => new Map((members.data?.items ?? []).flatMap((m) => (m.userId ? [[m.userId, m.name] as const] : []))), [members.data]);
  const rows = queue.data ?? [];
  const looking = open ? rows.find((row) => row.id === open) : undefined;

  // MUT-2767: ticked rows approved together, from Waiting for you's heading
  const chosen = rows.filter((row) => selected.has(row.id));
  async function onApproveChosen() {
    setRefreshed(false);
    setClosed(null);
    setFailed(false);
    try {
      const done = await approveAll.mutateAsync(chosen);
      setSelected(new Set());
      if (done.closedMonth) setClosed(done.closedMonth);
      if (done.passed) setRefreshed(true);
      setAnnounce(tp('hosted.approval.approvedLeft', rows.length - done.approved));
    } catch {
      setFailed(true);
    }
    focusHead();
  }
  const bulk: Bulk | null =
    writable && rows.length > 0
      ? {
          all: rows.length,
          selected: chosen.length,
          state: chosen.length === 0 ? 'none' : chosen.length === rows.length ? 'all' : 'some',
          onAll: () => setSelected(chosen.length === rows.length ? new Set() : new Set(rows.map((row) => row.id))),
          onClear: () => {
            setSelected(new Set());
            focusHead();
          },
          action: t('hosted.approval.approve'),
          onAct: () => void onApproveChosen(),
          busy: approveAll.isPending || decide.isPending,
        }
      : null;

  /** DR8: after a decision, the next row's Approve takes focus (or the heading once the queue is empty). */
  function focusAfter(id: string) {
    const index = rows.findIndex((row) => row.id === id);
    const next = rows[index + 1] ?? rows[index - 1];
    requestAnimationFrame(() => (next ? approveButtons.current.get(next.id)?.focus() : heading.current?.focus()));
  }

  async function onDecide(expense: Expense, decision: 'APPROVED' | 'REJECTED', reason?: string) {
    setRefreshed(false);
    setClosed(null);
    try {
      await decide.mutateAsync({ expense, decision, ...(reason !== undefined ? { reason } : {}) });
      const left = rows.length - 1;
      setAnnounce(tp(decision === 'APPROVED' ? 'hosted.approval.approvedLeft' : 'hosted.approval.rejectedLeft', left));
      setRejecting(null);
      if (open === expense.id) setOpen?.(undefined);
      focusAfter(expense.id);
    } catch (error) {
      // Someone changed or decided it meanwhile: the queue reads the server again and says so.
      const month = closedMonthOf(error);
      if (month) setClosed(month);
      else if (error instanceof ApiError && error.code === 'CONFLICT') setRefreshed(true);
      else throw error;
    }
  }

  return (
    <>
      {!embedded && (
        <>
          <PageHeader help="expenses" title={t('hosted.destinations.expenses')} headingRef={heading} />
          <ExpensesNav active={null} />
        </>
      )}
      {head?.(bulk)}
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      {closed && <ClosedMonthNotice month={closed} profile={profile} />}
      {failed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.documentFirst.failed')}</span>
        </div>
      )}
      {refreshed && (
        <div className="hp-banner hp-banner-info" role="status">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.approval.refreshed')}</span>
        </div>
      )}
      <QueryView queries={[queue]} data={queue.data} isEmpty={(data) => data.length === 0} empty={<Empty title={t('hosted.approval.empty')} />}>
        {(items) => (
          <ul className="hp-passkey-list hp-approval-list" aria-label={t('hosted.approval.title')}>
            {items.map((expense) => (
              <ApprovalRow
                key={expense.id}
                expense={expense}
                who={expense.createdByUserId ? (names.get(expense.createdByUserId) ?? '') : ''}
                busy={approveAll.isPending || (decide.isPending && decide.variables?.expense.id === expense.id)}
                writable={writable}
                rejecting={rejecting === expense.id}
                {...(setOpen ? { onOpen: () => setOpen(expense.id) } : {})}
                {...(head && writable
                  ? {
                      selected: selected.has(expense.id),
                      onSelect: (on: boolean) => setSelected((now) => (on ? new Set(now).add(expense.id) : new Set([...now].filter((id) => id !== expense.id)))),
                    }
                  : {})}
                approveRef={(el) => {
                  if (el) approveButtons.current.set(expense.id, el);
                  else approveButtons.current.delete(expense.id);
                }}
                onApprove={() => void onDecide(expense, 'APPROVED')}
                onReject={() => setRejecting(expense.id)}
                onCancelReject={() => setRejecting(null)}
                onSaveRejection={(reason) => void onDecide(expense, 'REJECTED', reason)}
              />
            ))}
          </ul>
        )}
      </QueryView>
      {looking && (
        <ExpenseDrawer
          key={looking.id}
          profileId={profile.id}
          timezone={profile.timezone}
          mode="edit"
          expenseId={looking.id}
          onClose={() => setOpen?.(undefined)}
          firm={profile.business}
          readOnly={!writable}
          decision={
            <div className="drawer-footer-right">
              <Button
                variant="secondary"
                onClick={() => {
                  setOpen?.(undefined);
                  setRejecting(looking.id);
                }}
                disabled={decide.isPending}
              >
                {t('hosted.approval.reject')}
              </Button>
              <Button onClick={() => void onDecide(looking, 'APPROVED')} disabled={decide.isPending}>
                {t('hosted.approval.approve')}
              </Button>
            </div>
          }
        />
      )}
    </>
  );
}

interface ApprovalRowProps {
  expense: Expense;
  who: string;
  busy: boolean;
  writable: boolean;
  rejecting: boolean;
  /** Opens the expense and its receipt; without it the row is text only. */
  onOpen?: () => void;
  /** MUT-2767: its box, where several are approved together. */
  selected?: boolean;
  onSelect?: (on: boolean) => void;
  approveRef: (el: HTMLButtonElement | null) => void;
  onApprove: () => void;
  onReject: () => void;
  onCancelReject: () => void;
  onSaveRejection: (reason: string) => void;
}

function ApprovalRow({ expense, who, busy, writable, rejecting, onOpen, selected = false, onSelect, approveRef, onApprove, onReject, onCancelReject, onSaveRejection }: ApprovalRowProps) {
  const { t, language } = useLanguage();
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const what = expense.title?.trim() || expense.vendor?.trim() || '—';

  function submit(event: FormEvent) {
    event.preventDefault();
    if (reason.trim() === '') {
      setMissing(true);
      return;
    }
    onSaveRejection(reason.trim());
  }

  return (
    <li className="hp-passkey-row hp-approval-row" data-testid="approval-row">
      {onSelect && (
        <label className="hp-wait-tick">
          <input type="checkbox" checked={selected} onChange={(event) => onSelect(event.target.checked)} aria-label={t('hosted.review.select', { name: what })} />
        </label>
      )}
      <div className="hp-passkey-text">
        {onOpen ? (
          <button type="button" className="hp-passkey-name hp-review-title-btn" onClick={onOpen}>
            <bdi>{what}</bdi>
          </button>
        ) : (
          <span className="hp-passkey-name">
            <bdi>{what}</bdi>
          </span>
        )}
        <span className="hp-option-sub">
          {who && (
            <>
              <bdi>{who}</bdi>
              {' · '}
            </>
          )}
          {formatDay(expense.occurredOn, language)}
        </span>
      </div>
      <span className="hp-approval-amount">
        <DecimalAmount value={expense.amount} currency={expense.currency} />
      </span>
      {writable && !rejecting && (
        <div className="hp-passkey-actions hp-approval-actions">
          <Button ref={approveRef} size="sm" onClick={onApprove} disabled={busy}>
            {t('hosted.approval.approve')}
          </Button>
          <Button size="sm" variant="secondary" onClick={onReject} disabled={busy}>
            {t('hosted.approval.reject')}
          </Button>
        </div>
      )}
      {writable && rejecting && (
        <form className="hp-passkey-confirm hp-approval-reject" onSubmit={submit} noValidate>
          <Input
            label={t('hosted.approval.reason')}
            value={reason}
            maxLength={500}
            autoFocus
            required
            error={missing ? t('hosted.approval.reasonRequired') : undefined}
            onChange={(event) => {
              setReason(event.target.value);
              setMissing(false);
            }}
          />
          <div className="hp-passkey-actions hp-approval-actions">
            <Button type="submit" size="sm" variant="danger" disabled={busy}>
              {t('hosted.approval.saveRejection')}
            </Button>
            <Button type="button" size="sm" variant="secondary" onClick={onCancelReject}>
              {t('hosted.approval.cancel')}
            </Button>
          </div>
        </form>
      )}
    </li>
  );
}
