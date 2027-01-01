import { useState } from 'react';
import { Switch } from '../../../components/ui/Switch';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import type { HostedProfile, PaymentAccount } from '../../api/client';
import { AccountForm } from '../../components/TransferAccountForm';
import { Unfold } from '../../components/Unfold';
import { invoicingWorthAsking, useIssuer } from '../../data/issuingQueries';
import { usePaymentAccounts } from '../../data/paymentAccountQueries';
import { useUpdateProfile } from '../../data/profileQueries';
import { answerOf, bankLabel, hasFullDetails, isPrinted, showsBankDetails, transferAccountsOf, prefillOf } from '../../data/transferRules';
import { useMe } from '../../session/me';

type Editing = { at: 'mark' | 'edit'; account: PaymentAccount } | { at: 'add' } | null;

/**
 * MUT-2809: "Show my bank details on the invoice". The switch is the business's saved "paid by transfer" answer, saved on
 * its own at once; off never touches the account's print mark, so on again prints the same account. Bank accounts only.
 * Nothing prints until an account is chosen, and until then nothing is saved as on. Never a digit in an event.
 */
export function BankDetailsSwitch({ profile }: { profile: HostedProfile }) {
  const { t, language } = useLanguage();
  const me = useMe();
  const query = usePaymentAccounts(profile.id);
  const answer = useUpdateProfile(profile.id);
  const issuer = useIssuer(profile.id, invoicingWorthAsking(profile, me));
  const [opened, setOpened] = useState(false);
  const [editing, setEditing] = useState<Editing>(null);
  const accounts = transferAccountsOf(query.data);
  const printed = accounts.find(isPrinted) ?? null;
  // Exactly one is ticked: the account being chosen, else the printed one (two ticks in one group and the browser keeps the wrong one).
  const ticked = editing?.at === 'mark' ? editing.account.id : printed?.id;
  const asked = answerOf(profile);
  const saved = showsBankDetails(asked, printed !== null);
  const on = saved || opened;
  if (query.isLoading || query.isError) return null;

  const save = (yes: boolean) => {
    if (asked === yes || answer.isPending) return;
    answer.mutate({ body: { customersPayByTransfer: yes }, version: profile.version }, { onSuccess: () => void trackPortal('business_details_answered', { pays_by_transfer: yes ? 'yes' : 'no', source: 'settings' }) });
  };
  const toggle = (next: boolean) => {
    setOpened(next);
    setEditing(null);
    if (!next) {
      if (saved) save(false);
    } else if (printed) save(true);
  };
  const cancel = () => {
    setEditing(null);
    if (accounts.length === 0) toggle(false);
  };
  const done = (account?: PaymentAccount, moved = false) => {
    setEditing(null);
    if (account?.onDocuments) save(true);
    if (moved) void trackPortal('payment_account_print_mark_moved', { from: 'settings' });
  };

  // With no account yet, switching on opens the add form itself.
  const adding = editing?.at === 'add' || accounts.length === 0;
  const holderDefault = printed?.holderName || profile.name;
  const legacyText = issuer.data?.bankDetails?.trim() ?? '';
  const form = (target: Editing) => (
    <AccountForm
      key={target && target.at !== 'add' ? `${target.at}-${target.account.id}` : 'add'}
      profile={profile}
      account={target && target.at !== 'add' ? target.account : null}
      mode={target?.at ?? 'add'}
      printed={printed}
      holderDefault={holderDefault}
      {...(!printed && legacyText && (!target || target.at === 'add') ? { prefill: prefillOf(legacyText, holderDefault) } : {})}
      onCancel={cancel}
      onDone={done}
    />
  );

  return (
    <div className="hp-bank-switch">
      <div className="hp-bank-switch-line">
        <span id="hp-bank-switch-label" className="hp-setup-label">
          {t('hosted.invoicing.defaults.showBankDetails')}
        </span>
        <Switch checked={on} onChange={toggle} labelledBy="hp-bank-switch-label" disabled={answer.isPending} />
      </div>
      {answer.isError && (
        <p role="status" className="hp-field-error">
          {t('hosted.businessDetails.saveFailed')}
        </p>
      )}
      <Unfold open={on}>
        {on && (
          <div className="hp-bank-switch-accounts">
            {accounts.map((account) => (
              <div key={account.id} className="hp-transfer-account">
                <div className="hp-you-row hp-transfer-row-line">
                  <label className="hp-you-row-text hp-bank-switch-pick">
                    <input type="radio" name="hp-bank-printed" checked={account.id === ticked} onChange={() => setEditing(isPrinted(account) ? null : { at: 'mark', account })} />
                    <span>
                      <span className="hp-you-row-label">
                        {bankLabel(account, language)}{' '}
                        <bdi dir="ltr" className="hp-account-tail">
                          {isPrinted(account) && hasFullDetails(account) ? [account.branchCode, account.accountNumber].filter(Boolean).join(' · ') : `••${account.tail}`}
                        </bdi>
                      </span>
                      {isPrinted(account) && <small className="hp-transfer-mark">{t('hosted.businessDetails.printsMark')}</small>}
                    </span>
                  </label>
                  {isPrinted(account) && (
                    <button type="button" className="hp-link-button hp-transfer-action" onClick={() => setEditing({ at: 'edit', account })}>
                      {t('hosted.paymentAccounts.edit')}
                    </button>
                  )}
                </div>
                {editing && editing.at !== 'add' && editing.account.id === account.id && form(editing)}
              </div>
            ))}
            {adding ? (
              form({ at: 'add' })
            ) : (
              <button type="button" className="hp-link-button hp-bank-switch-add" onClick={() => setEditing({ at: 'add' })}>
                + {t('hosted.businessDetails.add')}
              </button>
            )}
          </div>
        )}
      </Unfold>
    </div>
  );
}
