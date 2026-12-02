import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useLanguage, useT } from '../../../lib/i18n/core';
import { api, type PartnerFunnelRow, type PartnerReferralRow, type PartnerReportQuery } from '../../api/client';
import { Drawer } from '../../components/Drawer';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { operatorAccountPartnerKey, useOperatorAccountPartner, useOperatorPartnerReferrals } from '../../data/operatorPartnerQueries';
import { formatReportDay } from '../../format/reportFormat';
import { StepUpFailureBanner, useOperatorRun } from '../../operator/OperatorStepUp';
import { FLAGS, FlagBadge, SOURCES, SourceBadge, StatusBadge } from './partnerLabels';

/** How long "New link" waits for Undo before the rotation is sent (MUT-1020 addendum: no server undo, the call is simply late). */
export const UNDO_WINDOW_MS = 5000;

/**
 * MUT-1020 (ux.md F6): a partner's drawer. His terms and link, the source split (D-1), New link with a 5 s Undo, and
 * his anonymised referrals. The rotate call goes out only when the window runs out, the drawer closes or the page
 * unloads, so the old link works through the window. The passkey step-up (if due) happens at the press, never later.
 * Overriding a single referral needs the client's account id, which this list never carries; that stays on the account page.
 */
export function OperatorPartnerDrawer({ row, query, onClose }: { row: PartnerFunnelRow; query: PartnerReportQuery; onClose: () => void }) {
  const t = useT();
  const partnerId = row.partnerUserId!;
  const flush = useRef<(() => void) | null>(null);

  const close = useCallback(() => {
    flush.current?.();
    onClose();
  }, [onClose]);

  return (
    <Drawer title={row.partnerEmail ?? t('hosted.operator.partners.removed')} onClose={close} closeLabel={t('common.close')}>
      <div className="hp-partner-drawer">
        <Facts partnerId={partnerId} row={row} flush={flush} />
        <section aria-label={t('hosted.operator.partners.detail.referrals')}>
          <h3>{t('hosted.operator.partners.detail.referrals')}</h3>
          <Referrals partnerId={partnerId} query={query} />
        </section>
      </div>
    </Drawer>
  );
}

function Facts({ partnerId, row, flush }: { partnerId: string; row: PartnerFunnelRow; flush: React.MutableRefObject<(() => void) | null> }) {
  const t = useT();
  const { language } = useLanguage();
  const account = useOperatorAccountPartner(partnerId);
  const terms = account.data?.partner.terms;
  return (
    <section>
      {row.partnerEmail && <p className="hp-settle-context"><bdi dir="ltr">{row.partnerEmail}</bdi></p>}
      <dl className="hp-partner-facts">
        {terms && (
          <div>
            <dt>{t('hosted.operator.partners.detail.terms')}</dt>
            <dd>{formatReportDay(terms.acceptedAt.slice(0, 10), language)}</dd>
          </div>
        )}
        <div>
          <dt>{t('hosted.operator.partners.detail.source')}</dt>
          <dd className="hp-partner-sources">
            {SOURCES.filter((s) => row.bySource[s] > 0).map((s) => (
              <span key={s}>
                <SourceBadge source={s} /> <bdi dir="ltr">{row.bySource[s]}</bdi>
              </span>
            ))}
          </dd>
        </div>
        {FLAGS.some((f) => row.flags[f] > 0) && (
          <div>
            <dt>{t('hosted.operator.partners.cols.flags')}</dt>
            <dd>
              {FLAGS.filter((f) => row.flags[f] > 0).map((f) => (
                <FlagBadge key={f} flag={f} count={row.flags[f]} />
              ))}
            </dd>
          </div>
        )}
      </dl>
      {account.data?.partner.active && <NewLink partnerId={partnerId} flush={flush} />}
    </section>
  );
}

type Pending = { flush: () => void; cancel: () => void };

/** New link: "New link created · Undo" for 5 s, then the rotation goes out (or at once when the drawer closes or the page unloads). */
function NewLink({ partnerId, flush }: { partnerId: string; flush: React.MutableRefObject<(() => void) | null> }) {
  const t = useT();
  const queryClient = useQueryClient();
  const run = useOperatorRun(null);
  const [toast, setToast] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = useRef<Pending | null>(null);

  // Early close (the drawer's Close, Escape, an unmount) or the page going away sends what is waiting.
  useEffect(() => {
    flush.current = () => pending.current?.flush();
    const onHide = () => pending.current?.flush();
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      pending.current?.flush();
      flush.current = null;
    };
  }, [flush]);

  async function press() {
    if (pending.current) return;
    setFailed(false);
    let settle!: (answer: 'send' | 'cancel') => void;
    const answer = new Promise<'send' | 'cancel'>((resolve) => (settle = resolve));
    const timer = setTimeout(() => settle('send'), UNDO_WINDOW_MS);
    pending.current = { flush: () => (clearTimeout(timer), settle('send')), cancel: () => (clearTimeout(timer), settle('cancel')) };
    setToast(true);
    try {
      // The step-up (if due) runs now, at the press; the call itself waits for the window.
      const link = await run.run(async () => ((await answer) === 'send' ? api.operatorRotatePartnerLink(partnerId) : null));
      if (link) await queryClient.invalidateQueries({ queryKey: operatorAccountPartnerKey(partnerId) });
    } catch {
      setFailed(true);
    } finally {
      clearTimeout(timer);
      pending.current = null;
      setToast(false);
    }
  }

  return (
    <div className="hp-partner-newlink">
      <Button type="button" variant="secondary" disabled={toast || run.busy && !toast} onClick={() => void press()}>
        {t('hosted.operator.partners.detail.newLink')}
      </Button>
      {toast && (
        <p className="hp-partner-undo" role="status">
          <span>{t('hosted.operator.partners.detail.created')}</span>{' '}
          <button type="button" onClick={() => pending.current?.cancel()}>
            {t('hosted.operator.partners.detail.undo')}
          </button>
        </p>
      )}
      {run.failure && <StepUpFailureBanner failure={run.failure} error={run.failureError} />}
      {failed && (
        <p className="hp-field-error" role="alert">
          {t('hosted.operator.failed')}
        </p>
      )}
    </div>
  );
}

function Referrals({ partnerId, query }: { partnerId: string; query: PartnerReportQuery }) {
  const t = useT();
  const list = useOperatorPartnerReferrals(partnerId, query);
  return (
    <QueryView queries={[list]} data={list.data?.referrals} isEmpty={(r) => r.length === 0} loading={<Skeleton rows={3} />} empty={<Empty title={t('hosted.operator.partners.detail.none')} />}>
      {(referrals) => (
        <ul className="hp-passkey-list hp-operator-list" aria-label={t('hosted.operator.partners.detail.referrals')}>
          {referrals.map((r) => (
            <ReferralItem key={`${r.clientId}-${r.signedUpAt}`} referral={r} />
          ))}
        </ul>
      )}
    </QueryView>
  );
}

function ReferralItem({ referral }: { referral: PartnerReferralRow }) {
  const t = useT();
  const { language } = useLanguage();
  const day = (iso: string) => formatReportDay(iso.slice(0, 10), language);
  return (
    <li className="hp-passkey-row" data-client={referral.clientId}>
      <span className="hp-passkey-text">
        <span className="hp-passkey-name">
          <bdi dir="ltr">{referral.clientId}</bdi> <SourceBadge source={referral.source} /> <StatusBadge status={referral.status} />
        </span>
        <span className="hp-option-sub">
          {t('hosted.operator.partners.detail.joined')} {day(referral.signedUpAt)}
          {referral.firstPaidAt && (
            <>
              {' · '}
              {t('hosted.operator.partners.detail.firstPayment')} {day(referral.firstPaidAt)}
            </>
          )}
        </span>
        {FLAGS.some((f) => referral.flags[f]) && (
          <span className="hp-option-sub">
            {FLAGS.filter((f) => referral.flags[f]).map((f) => (
              <FlagBadge key={f} flag={f} />
            ))}
          </span>
        )}
      </span>
    </li>
  );
}
