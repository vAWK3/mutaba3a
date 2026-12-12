import { useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { ErrorIcon } from '../../components/icons/generated';
import { useLanguage } from '../../lib/i18n/core';
import { formatMonth } from '../format/ledger';
import { useReopenMonth } from '../data/closeQueries';

/**
 * MUT-1728 (AC2, decision #8 2026-12-10: the office may reopen): a write inside a client's book refused because its month is
 * closed. Named in the open drawer with «Reopen {month}»; the reason the server asks for is one field, then the drawer
 * keeps every value and the person saves again. Where the office can't write, the drawer shows the plain refusal instead.
 */
export function OfficeReopenNotice({ profileId, month, onReopened, className }: { profileId: string; month: string; onReopened: () => void; className?: string }) {
  const { t, language } = useLanguage();
  const reopen = useReopenMonth(profileId);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = formatMonth(month, language);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (reason.trim() === '') {
      setMissing(true);
      return;
    }
    setFailed(false);
    reopen.mutate({ month, reason: reason.trim() }, { onSuccess: onReopened, onError: () => setFailed(true) });
  };

  return (
    <div className={`hp-banner hp-banner-error${className ? ` ${className}` : ''}`} role="alert" data-testid="closed-month-notice">
      <ErrorIcon className="hp-banner-icon" />
      <span>
        {t('hosted.close.refusedOwner', { month: name })}
        {!asking && (
          <>
            {' '}
            <button type="button" className="hp-link-button" onClick={() => setAsking(true)}>
              {t('hosted.close.reopenMonth', { month: name })}
            </button>
          </>
        )}
        {asking && (
          <form className="hp-office-reopen" onSubmit={submit} noValidate>
            <Input
              label={t('hosted.close.reason')}
              value={reason}
              maxLength={500}
              autoFocus
              required
              error={missing ? t('hosted.approval.reasonRequired') : failed ? t('hosted.officeBook.saveFailed') : undefined}
              onChange={(event) => {
                setReason(event.target.value);
                setMissing(false);
              }}
            />
            <Button type="submit" size="sm" disabled={reopen.isPending}>
              {t('hosted.close.reopenMonth', { month: name })}
            </Button>
          </form>
        )}
      </span>
    </div>
  );
}
