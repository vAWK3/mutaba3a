import { useId, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { BlockingDialog } from '../../../components/ui/BlockingDialog';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { HostedProfile } from '../../api/client';
import { useToast } from '../../components/Toast';
import type { BooksMonth } from '../../data/booksMonths';
import { useCloseMonth, useReopenMonth } from '../../data/closeQueries';
import { formatMonth } from '../../format/ledger';
import { useWriteGate } from '../../session/me';
import { ReopenMonthForm } from '../members/ReopenMonthForm';
import { STEP_TITLE, stepsOf, type StepKey } from './booksRules';
import { BooksStateChip } from './BooksStateChip';
import { useCloseState } from './closeState';

function WaitingApproval({ profile, count }: { profile: HostedProfile; count: number }) {
  const { t } = useLanguage();
  const tp = useTp();
  if (count === 0) return null;
  return (
    <p className="hp-books-waiting">
      <span>{tp('hosted.close.waiting', count)}</span>{' '}
      <Link to={`/p/${profile.id}/expenses/approve`} className="hp-link-button">
        {t('hosted.close.review')}
      </Link>
    </p>
  );
}

/** Step 5: Ready or what is left, and Close {month}. */
export function CloseStep({ profile, month, onAsk }: { profile: HostedProfile; month: BooksMonth; onAsk: () => void }) {
  const { t, language } = useLanguage();
  const state = useCloseState(profile, month);
  return (
    <div className="hp-books-done">
      <WaitingApproval profile={profile} count={state.waiting} />
      {state.may && (
        <Button onClick={onAsk} disabled={!state.ready}>
          {t('hosted.close.closeMonth', { month: formatMonth(month.month, language) })}
        </Button>
      )}
    </div>
  );
}

/**
 * The question before a close: what the month still misses, and, on the first close, that the months before it close
 * too, with those that still have something.
 */
export function CloseDialog({ profile, month, earlier, first, onStep, onCancel }: { profile: HostedProfile; month: BooksMonth; earlier: readonly BooksMonth[]; first: boolean; onStep: (step: StepKey) => void; onCancel: () => void }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const titleId = useId();
  const close = useCloseMonth(profile.id);
  const state = useCloseState(profile, month);
  const name = formatMonth(month.month, language);
  const missing = stepsOf(month).filter((step) => (step.count ?? 0) > 0);
  const onClose = () =>
    close.mutate(month.month, {
      onSuccess: () => showToast(t('hosted.close.closedFlash', { month: name }), { tone: 'info' }),
      onError: () => showToast(t('hosted.members.failed'), { tone: 'error' }),
      onSettled: onCancel,
    });

  return (
    <BlockingDialog labelledBy={titleId} className="hp-card hp-signin-card hp-terms-dialog hp-books-dialog">
      <h2 id={titleId}>{t('hosted.close.closeAsk', { month: name })}</h2>
      {missing.length > 0 && (
        <ul className="hp-books-list" aria-label={t('hosted.close.tab')}>
          {missing.map((step) => (
            <li key={step.key}>
              <button type="button" className="hp-books-row press" onClick={() => onStep(step.key)}>
                <span className="hp-books-row-name">{t(STEP_TITLE[step.key])}</span>
                <span className="hp-books-count">{step.count}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {first && (
        <>
          <p className="hp-books-earlier">{t('hosted.books.earlierClose')}</p>
          {earlier.length > 0 && (
            <ul className="hp-books-list">
              {earlier.map((m) => (
                <li key={m.month} className="hp-books-row">
                  <span className="hp-books-row-name">{formatMonth(m.month, language)}</span>
                  <span>{tp('hosted.books.left', m.left)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <WaitingApproval profile={profile} count={state.waiting} />
      <div className="hp-books-actions">
        <Button variant="ghost" onClick={onCancel} disabled={close.isPending}>
          {t('common.cancel')}
        </Button>
        <Button onClick={onClose} disabled={!state.ready} isLoading={close.isPending} keepLabelWhileLoading>
          {t('hosted.close.closeMonth', { month: name })}
        </Button>
      </div>
    </BlockingDialog>
  );
}

/** A closed month; the latest one can be reopened by an owner, with a reason. */
export function ClosedMonth({ profile, month, latest }: { profile: HostedProfile; month: BooksMonth; latest: boolean }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const { writable } = useWriteGate();
  const reopen = useReopenMonth(profile.id);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const may = latest && writable && (profile.role === 'OWNER' || (!profile.role && profile.owned !== false));
  const onReopen = (event: FormEvent, text: string) => {
    event.preventDefault();
    reopen.mutate({ month: month.month, reason: text }, { onSuccess: () => setAsking(false), onError: () => showToast(t('hosted.members.failed'), { tone: 'error' }) });
  };
  return (
    <div className="hp-books-done">
      <BooksStateChip month={month} />
      {may &&
        (asking ? (
          <ReopenMonthForm month={formatMonth(month.month, language)} reason={reason} onReason={setReason} onSubmit={onReopen} onCancel={() => setAsking(false)} busy={reopen.isPending} />
        ) : (
          <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>
            {t('hosted.close.reopen')}
          </Button>
        ))}
    </div>
  );
}
