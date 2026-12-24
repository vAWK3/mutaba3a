import { useState, type FormEvent } from 'react';
import { Link, Navigate } from '@tanstack/react-router';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { HostedProfile } from '../../api/client';
import { InPlaceConfirm } from '../../components/InPlaceConfirm';
import { QueryView } from '../../components/QueryView';
import { SectionTabs } from '../../components/SectionTabs';
import { useToast } from '../../components/Toast';
import { useCloseMonth, useMonthClose, useReopenMonth } from '../../data/closeQueries';
import { maySeeTeamPage } from '../../data/roleAccess';
import { formatMonth } from '../../format/ledger';
import { useWriteGate } from '../../session/me';
import { destinationPath } from '../../shell/destinations';
import { useBusinessBack } from '../../shell/nav/useBusinessBack';
import { PageHeader } from '../views/shared';
import { useFirmTabs } from './firmTabs';

/**
 * MUT-312 (firm-books §9, DR4, DR10, ux §3.3): Firm › Month close. The month a close may take next, with Close {month}
 * (asked in place); while expenses in it wait for approval, they are listed with Review and Close stays off. The latest
 * closed month carries a lavender Closed pill; an owner reopens it with a reason. Nothing here is an amount.
 */
export function MonthClosePage({ profile }: { profile: HostedProfile }) {
  if (!maySeeTeamPage(profile)) return <Navigate to={destinationPath(profile.id, 'home')} replace />;
  return <MonthCloseBody profile={profile} />;
}

function MonthCloseBody({ profile }: { profile: HostedProfile }) {
  const { t, language } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const { writable } = useWriteGate();
  const tabs = useFirmTabs(profile);
  const back = useBusinessBack(undefined);
  const view = useMonthClose(profile.id);
  const close = useCloseMonth(profile.id);
  const reopen = useReopenMonth(profile.id);
  const [confirming, setConfirming] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const month = (m: string) => formatMonth(m, language);

  function onClose(next: string) {
    close.mutate(next, {
      onSuccess: () => showToast(t('hosted.close.closedFlash', { month: month(next) }), { tone: 'info' }),
      onError: () => showToast(t('hosted.members.failed'), { tone: 'error' }),
      onSettled: () => setConfirming(false),
    });
  }

  function onReopen(event: FormEvent, latest: string) {
    event.preventDefault();
    if (reason.trim() === '') {
      setMissing(true);
      return;
    }
    reopen.mutate(
      { month: latest, reason: reason.trim() },
      {
        onSuccess: () => {
          setReopening(false);
          setReason('');
        },
        onError: () => showToast(t('hosted.members.failed'), { tone: 'error' }),
      },
    );
  }

  return (
    <>
      <PageHeader title={t('hosted.close.tab')} back={back} />
      <SectionTabs {...tabs} />
      <QueryView queries={[view]} data={view.data}>
        {(data) => (
          <ul className="hp-passkey-list hp-close-list" aria-label={t('hosted.close.tab')}>
            {data.next && (
              <li className="hp-passkey-row" data-testid="close-next">
                <div className="hp-passkey-text">
                  <span className="hp-passkey-name">{month(data.next)}</span>
                  {data.pending.count > 0 && <span className="hp-option-sub">{tp('hosted.close.waiting', data.pending.count)}</span>}
                </div>
                {writable && !confirming && (
                  <div className="hp-passkey-actions">
                    <Button size="sm" disabled={data.pending.count > 0 || close.isPending} onClick={() => setConfirming(true)}>
                      {t('hosted.close.closeMonth', { month: month(data.next) })}
                    </Button>
                  </div>
                )}
                {confirming && (
                  <div className="hp-passkey-confirm">
                    <InPlaceConfirm
                      message={t('hosted.close.closeAsk', { month: month(data.next) })}
                      cancelLabel={t('common.cancel')}
                      confirmLabel={t('hosted.close.closeMonth', { month: month(data.next) })}
                      busy={close.isPending}
                      onCancel={() => setConfirming(false)}
                      onConfirm={() => onClose(data.next!)}
                    />
                  </div>
                )}
                {data.pending.count > 0 && (
                  <div className="hp-passkey-confirm">
                    <Link to={`/p/${profile.id}/expenses/approve`} className="hp-link-button">
                      {t('hosted.close.review')}
                    </Link>
                  </div>
                )}
              </li>
            )}
            {data.closedThrough && (
              <li className="hp-passkey-row" data-testid="close-latest">
                <div className="hp-passkey-text">
                  <span className="hp-passkey-name">{month(data.closedThrough)}</span>
                </div>
                <Badge variant="neutral" size="sm" className="hp-pill-closed">
                  {t('hosted.close.closed')}
                </Badge>
                {profile.role === 'OWNER' && writable && !reopening && (
                  <div className="hp-passkey-actions">
                    <Button size="sm" variant="secondary" onClick={() => setReopening(true)}>
                      {t('hosted.close.reopen')}
                    </Button>
                  </div>
                )}
                {reopening && (
                  <form className="hp-passkey-confirm" onSubmit={(event) => onReopen(event, data.closedThrough!)} noValidate>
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
                    />
                    <div className="hp-passkey-actions">
                      <Button type="submit" size="sm" disabled={reopen.isPending}>
                        {t('hosted.close.reopenMonth', { month: month(data.closedThrough) })}
                      </Button>
                      <Button type="button" size="sm" variant="secondary" onClick={() => setReopening(false)}>
                        {t('common.cancel')}
                      </Button>
                    </div>
                  </form>
                )}
              </li>
            )}
            {!data.next && !data.closedThrough && <li className="hp-passkey-row">{t('hosted.close.nothing')}</li>}
            {!data.next && data.closedThrough && <li className="hp-passkey-row hp-option-sub">{t('hosted.close.nothing')}</li>}
          </ul>
        )}
      </QueryView>
    </>
  );
}
