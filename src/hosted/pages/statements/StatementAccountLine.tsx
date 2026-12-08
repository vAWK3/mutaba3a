import { useState } from 'react';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { PaymentAccountKind, StatementRead } from '../../api/client';
import { PaymentAccountLine } from '../../components/paymentAccounts/PaymentAccountLine';
import { useLinkStatementAccount } from '../../data/bankStatementQueries';
import { mayManageAccounts } from '../../data/paymentAccountRules';
import { useProfile } from '../../session/me';

/**
 * MUT-1473 (rule 5): the statement's card or bank account in the review header. Linked by the reader's kind and last 4
 * digits it reads like the account line everywhere ("Card •••• 1234 · Change"). Not linked: the digits the statement prints
 * with Add (owners and bookkeepers: adds the account and links it) or "One of mine" (the list); no digits printed: "Which
 * card?" with the list. The statement's rows then read Paid with from it (the server fills them on linking).
 */
export function StatementAccountLine({ read, editable }: { read: StatementRead; editable: boolean }) {
  const { t } = useLanguage();
  const profile = useProfile();
  const link = useLinkStatementAccount(profile.id, read.id);
  const [choosing, setChoosing] = useState(false);
  const manage = mayManageAccounts(profile);
  const kind: PaymentAccountKind | null = read.paymentAccount?.kind ?? read.accountSuggestion?.kind ?? null;
  if (!kind) return null;
  const kindWord = t(kind === 'CARD' ? 'hosted.paymentAccounts.card' : 'hosted.paymentAccounts.account');
  const pick = (accountId: string | null) => {
    if (accountId && accountId !== read.paymentAccountId) link.mutate({ paymentAccountId: accountId });
  };

  if (read.paymentAccountId) {
    return <PaymentAccountLine profileId={profile.id} kind={kind} value={read.paymentAccountId} onChange={pick} canManage={manage} surface="statement" preselect={false} disabled={!editable} />;
  }
  const suggestion = read.accountSuggestion;
  if (!suggestion) return null;
  if (suggestion.tail === null || choosing) {
    return (
      <div className="hp-account-line">
        {suggestion.tail === null && <p>{t(kind === 'CARD' ? 'hosted.paymentAccounts.whichCard' : 'hosted.paymentAccounts.whichAccount')}</p>}
        <PaymentAccountLine profileId={profile.id} kind={kind} value={null} onChange={pick} canManage={manage} surface="statement" preselect={false} startOpen disabled={!editable} />
      </div>
    );
  }
  const add = () =>
    link.mutate(
      { createAccount: { kind, tail: suggestion.tail! } },
      { onSuccess: () => void trackPortal('payment_account_added', { kind: kind.toLowerCase(), source: 'statement' }) },
    );
  return (
    <p className="hp-account-line">
      {kindWord} <bdi dir="ltr" className="hp-account-tail">•••• {suggestion.tail}</bdi>
      {editable && manage && (
        <>
          {' · '}
          <button type="button" className="hp-link-button" disabled={link.isPending} onClick={add}>
            {t('hosted.paymentAccounts.add')}
          </button>
        </>
      )}
      {editable && (
        <>
          {' · '}
          <button type="button" className="hp-link-button" onClick={() => setChoosing(true)}>
            {t('hosted.paymentAccounts.oneOfMine')}
          </button>
        </>
      )}
    </p>
  );
}
