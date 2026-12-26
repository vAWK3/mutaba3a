import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLanguage } from '../../../lib/i18n/core';
import { api, type HostedProfile, type Payment } from '../../api/client';
import { createAttemptKey } from '../../data/attemptKey';
import { attachPayslip, moneyInErrorKey, useRefreshMoneyIn } from '../../data/moneyInQueries';
import type { MoneyKind } from '../../data/moneyIn';
import { useSignedFile } from '../../data/signedFile';
import { profileKey } from '../../session/me';
import { useToast } from '../Toast';
import { KindChips } from './KindChips';
import { PayslipField } from './fields';

/** MUT-2622: on an entry's drawer: what the money is, changed by one tap, and a salary's payslip. */
export function MoneyKindSection({ profile, payment }: { profile: HostedProfile; payment: Payment }) {
  const { t } = useLanguage();
  const toast = useToast();
  const refresh = useRefreshMoneyIn(profile.id);
  const [busy, setBusy] = useState(false);
  const kind = payment.moneyKind ?? null;
  const change = async (next: MoneyKind | null) => {
    setBusy(true);
    try {
      await api.redateIncome(profile.id, payment.id, { moneyKind: next }, String(payment.version));
    } catch (error) {
      toast(t(moneyInErrorKey(error)));
    }
    await refresh();
    setBusy(false);
  };
  return (
    <>
      <div className="form-group">
        <span className="form-label" aria-hidden="true">
          {t('hosted.moneyIn.kind')}
        </span>
        <KindChips value={kind} onChange={(next) => void change(next)} disabled={busy} />
      </div>
      {kind === 'SALARY' && <Payslip profile={profile} payment={payment} />}
    </>
  );
}

function Payslip({ profile, payment }: { profile: HostedProfile; payment: Payment }) {
  const { t } = useLanguage();
  const toast = useToast();
  const refresh = useRefreshMoneyIn(profile.id);
  const [attempt] = useState(createAttemptKey);
  const [busy, setBusy] = useState(false);
  const files = useQuery({ queryKey: profileKey(profile.id, 'attachments', 'payment', payment.id), queryFn: () => api.attachments(profile.id, { paymentId: payment.id }) });
  const file = files.data?.items.find((a) => a.status === 'READY');
  if (!files.data) return null;
  if (file) return <PayslipLink profileId={profile.id} attachmentId={file.id} name={file.filename} />;
  return (
    <PayslipField
      disabled={busy}
      onPick={(picked) => {
        if (!picked) return;
        setBusy(true);
        void attachPayslip(profile.id, payment.id, picked, attempt.keyFor([picked.name, picked.size]))
          .then(() => attempt.succeeded())
          .catch(() => toast(t('hosted.linkedDocs.uploadFailed')))
          .then(refresh)
          .finally(() => setBusy(false));
      }}
    />
  );
}

function PayslipLink({ profileId, attachmentId, name }: { profileId: string; attachmentId: string; name: string }) {
  const { t } = useLanguage();
  const url = useSignedFile(profileKey(profileId, 'attachments', 'file', attachmentId), () => api.attachmentDownload(profileId, attachmentId));
  return (
    <p className="hp-settle-note">
      {t('hosted.moneyIn.payslip')} ·{' '}
      {url.data ? (
        <a className="hp-link" href={url.data.url} target="_blank" rel="noreferrer">
          <bdi dir="auto">{name}</bdi>
        </a>
      ) : (
        <bdi dir="auto">{name}</bdi>
      )}
    </p>
  );
}
