import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { useLanguage } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { useMonthClose, useReopenMonth } from '../data/closeQueries';
import { formatMonth } from '../format/ledger';
import { ErrorIcon } from '../../components/icons/generated';
import { useToast } from './Toast';

/**
 * MUT-312 (DR4, ux §3.3): a write refused because its month is closed. Inline in the open drawer or row, naming the
 * month, never a toast alone; an owner reopens it right here (MUT-2553), so the form keeps every field. Months reopen
 * from the latest, so the notice offers that one until the refused month is open, then leaves.
 */
export function ClosedMonthNotice({ month, profile, className }: { month: string; profile: Pick<HostedProfile, 'id' | 'role'>; className?: string }) {
  const { t, language } = useLanguage();
  const owner = profile.role === 'OWNER';
  // The server just refused, so a copy read before that proves nothing: only an answer asked for since then counts.
  const view = useMonthClose(profile.id, owner, true);
  const current = view.isFetchedAfterMount ? view.data : undefined;
  const through = current?.closedThrough;
  // Read and nothing closes the refused month any more: saving again goes through.
  if (owner && current && (!through || through < month)) return null;
  const name = formatMonth(month, language);
  return (
    <div className={`hp-banner hp-banner-error${className ? ` ${className}` : ''}`} role="alert" data-testid="closed-month-notice">
      <ErrorIcon className="hp-banner-icon" />
      <div>
        {owner ? t('hosted.close.refusedOwner', { month: name }) : t('hosted.close.refused', { month: name })}
        {owner && through && <Reopen profileId={profile.id} month={through} />}
        {owner && view.isError && (
          <>
            {' '}
            <Link to={`/p/${profile.id}/firm/close`} target="_blank" className="hp-link-button">
              {t('hosted.close.reopenMonth', { month: name })}
            </Link>
          </>
        )}
      </div>
    </div>
  );
}

/** The reason and the reopening, in place. No form of its own: the notice sits inside the drawer's. */
function Reopen({ profileId, month }: { profileId: string; month: string }) {
  const { t, language } = useLanguage();
  const showToast = useToast();
  const reopen = useReopenMonth(profileId);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const label = t('hosted.close.reopenMonth', { month: formatMonth(month, language) });

  function submit() {
    if (reason.trim() === '') return setMissing(true);
    reopen.mutate(
      { month, reason: reason.trim() },
      {
        onSuccess: () => {
          setAsking(false);
          setReason('');
        },
        onError: () => showToast(t('hosted.members.failed'), { tone: 'error' }),
      },
    );
  }

  if (!asking) {
    return (
      <>
        {' '}
        <button type="button" className="hp-link-button" onClick={() => setAsking(true)}>
          {label}
        </button>
      </>
    );
  }
  return (
    <div className="hp-passkey-confirm">
      <Input
        label={t('hosted.close.reason')}
        value={reason}
        maxLength={500}
        autoFocus
        required
        error={missing ? t('hosted.approval.reasonRequired') : undefined}
        onChange={(event) => {
          setReason(event.target.value);
          setMissing(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          // Enter reopens; it must not save the form around the notice.
          event.preventDefault();
          submit();
        }}
      />
      <div className="hp-passkey-actions">
        <Button type="button" size="sm" disabled={reopen.isPending} onClick={submit}>
          {label}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={() => setAsking(false)}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}

/** MUT-1452: an Owed's or a Received's date in a closed month, with the Closed pill beside it. */
export function ClosedDate({ date, testId }: { date: string; testId: string }) {
  const { t } = useLanguage();
  return (
    <>
      {date}{' '}
      <Badge variant="neutral" size="sm" className="hp-pill-closed" data-testid={testId}>
        {t('hosted.close.closed')}
      </Badge>
    </>
  );
}
