import { useState } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import type { HostedProfile, IssuedDocType, PaymentAccount } from '../api/client';
import { usePaymentAccounts } from '../data/paymentAccountQueries';
import { transferLineAsked, type TransferChoice } from '../data/transferLineRules';
import { EMPTY_TRANSFER_FORM, OTHER_BANK, TYPED_BANK, bankLabel, hasFullDetails, isPrinted, transferAccountsOf, transferFormFor, type TransferForm } from '../data/transferRules';
import { TransferDetailsFields } from './TransferDetailsFields';
import { Unfold } from './Unfold';

/**
 * MUT-1580 (ADR-488, ux.md F4, MUT-1473's `PaymentAccountLine` pattern): the one quiet line under the due date,
 * «Transfer details · Hapoalim 12 · 532 · 284417 · Change», prefilled with the printed account. Change opens a short
 * list in place: the printed account, the other bank accounts (bank and last 4), «Don't print on this one» and «+ Add
 * account». Another saved account has no number (strict ADR-488), so its fields open under the line for this invoice:
 * the bank is fixed, the number must end in its last 4, and the switch «Print it on future invoices» (off) moves the
 * mark when turned on, said in one line right under it. Owners and co-owners add and move the mark; a bookkeeper picks,
 * types an account's number for this invoice or removes. Never a settings page, never a digit in an event.
 */
export interface TransferLineProps {
  profile: HostedProfile;
  docType: IssuedDocType;
  choice: TransferChoice;
  onChoice: (choice: TransferChoice) => void;
  /** Issue was pressed: every field shows what is missing. */
  showErrors: boolean;
  disabled?: boolean;
  /** An error from writing the account before issuing (the mark move or the saved account). */
  writeFailed?: boolean;
}

export function TransferLine({ profile, docType, choice, onChoice, showErrors, disabled = false, writeFailed = false }: TransferLineProps) {
  const { t, language } = useLanguage();
  const query = usePaymentAccounts(profile.id);
  const [listOpen, setListOpen] = useState(false);
  const owner = profile.role === 'OWNER' || (profile.role === null && profile.owned === true);
  const accounts = transferAccountsOf(query.data);
  const printed = accounts.find(isPrinted) ?? null;
  const others = accounts.filter((a) => !isPrinted(a));
  if (!transferLineAsked(profile, docType) || query.isLoading || query.isError) return null;
  if (!printed && others.length === 0 && !owner) return null;

  const holder = printed?.holderName || profile.name;
  const open = (next: TransferChoice) => {
    setListOpen(false);
    onChoice(next);
  };
  const pickPrinted = () => open({ kind: 'printed' });
  const pickOther = (account: PaymentAccount) => open({ kind: 'other', accountId: account.id, form: transferFormFor(profile, { ...EMPTY_TRANSFER_FORM, bank: account.bankCode ?? OTHER_BANK, bankName: account.bankName ?? '', holder }), printNext: false });
  const pickAdd = () => open({ kind: 'added', form: transferFormFor(profile, { ...EMPTY_TRANSFER_FORM, holder }), saveNext: !printed });
  const patchForm = (patch: Partial<TransferForm>) => {
    if (choice.kind === 'other' || choice.kind === 'added') onChoice({ ...choice, form: { ...choice.form, ...patch } });
  };

  const account = choice.kind === 'other' ? (accounts.find((a) => a.id === choice.accountId) ?? null) : null;
  const clears = printed && ((choice.kind === 'other' && choice.printNext) || (choice.kind === 'added' && choice.saveNext))
    ? t('hosted.businessDetails.clearsOld', { bank: bankLabel(printed, language, false), tail: printed.tail })
    : null;

  const summary = () => {
    if (choice.kind === 'none') return <span>{t('hosted.businessDetails.notPrinted')}</span>;
    if (choice.kind === 'printed') return printed ? <AccountText account={printed} /> : null;
    if (choice.kind === 'other' && account) {
      return (
        <>
          {bankLabel(account, language)}{' '}
          <bdi dir="ltr" className="hp-account-tail">
            {choice.form.account && (choice.form.branch || choice.form.bank === TYPED_BANK) ? [choice.form.branch, choice.form.account].filter(Boolean).join(' · ') : `••${account.tail}`}
          </bdi>
          {!choice.printNext && <span className="hp-account-tag"> · {t('hosted.businessDetails.oneOff')}</span>}
        </>
      );
    }
    return choice.kind === 'added' && !choice.saveNext ? <span className="hp-account-tag">{t('hosted.businessDetails.oneOff')}</span> : null;
  };

  const adding = choice.kind === 'added';
  const fieldsOpen = choice.kind === 'other' || choice.kind === 'added';
  const switchOn = choice.kind === 'other' ? choice.printNext : choice.kind === 'added' ? choice.saveNext : false;
  const setSwitch = (on: boolean) => {
    if (choice.kind === 'other') onChoice({ ...choice, printNext: on });
    else if (choice.kind === 'added') onChoice({ ...choice, saveNext: on });
  };

  return (
    <div className="hp-account-line hp-transfer-line" aria-live="polite">
      {!printed && others.length === 0 && choice.kind !== 'added' ? (
        <p>
          <button type="button" className="hp-link-button" disabled={disabled} onClick={pickAdd}>
            {t('hosted.businessDetails.transferAdd')}
          </button>
        </p>
      ) : (
        <p>
          <span>{t('hosted.businessDetails.transferLabel')}</span>
          {summary() && <> · {summary()}</>}
          {' · '}
          <button type="button" className="hp-link-button" disabled={disabled} aria-expanded={listOpen} onClick={() => setListOpen((current) => !current)}>
            {t('hosted.paymentAccounts.change')}
          </button>
        </p>
      )}
      <Unfold open={listOpen}>
        <ul className="hp-account-list" aria-label={t('hosted.businessDetails.transferLabel')}>
          {printed && (
            <li>
              <button type="button" className="hp-account-row press" aria-pressed={choice.kind === 'printed'} onClick={pickPrinted}>
                <AccountText account={printed} />
              </button>
            </li>
          )}
          {others.map((other) => (
            <li key={other.id}>
              <button type="button" className="hp-account-row press" aria-pressed={choice.kind === 'other' && choice.accountId === other.id} onClick={() => pickOther(other)}>
                {bankLabel(other, language)}{' '}
                <bdi dir="ltr" className="hp-account-tail">
                  ••{other.tail}
                </bdi>
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="hp-account-row press" aria-pressed={choice.kind === 'none'} onClick={() => open({ kind: 'none' })}>
              {t('hosted.businessDetails.removeOne')}
            </button>
          </li>
          {owner && (
            <li>
              <button type="button" className="hp-link-button" onClick={pickAdd}>
                + {t('hosted.businessDetails.add')}
              </button>
            </li>
          )}
          {printed?.iban && choice.kind === 'printed' && (
            <li>
              <label className="hp-issue-switch">
                <input type="checkbox" checked={choice.iban ?? false} onChange={(e) => onChoice({ kind: 'printed', iban: e.target.checked })} />
                <span>{t('hosted.businessDetails.iban')}</span>
              </label>
            </li>
          )}
        </ul>
      </Unfold>
      <Unfold open={fieldsOpen}>
        {(choice.kind === 'other' || choice.kind === 'added') && (
          <div className="hp-transfer-form">
            <TransferDetailsFields
              value={choice.form}
              onChange={patchForm}
              disabled={disabled}
              showErrors={showErrors}
              {...(account ? { fixedBank: bankLabel(account, language), tail: account.tail } : {})}
            />
            {owner && (
              <label className="hp-issue-switch">
                <input type="checkbox" checked={switchOn} disabled={disabled} onChange={(e) => setSwitch(e.target.checked)} />
                <span>{t(adding ? 'hosted.businessDetails.saveNext' : 'hosted.businessDetails.printFromNow')}</span>
              </label>
            )}
            {clears && <p className="hp-transfer-clears">{clears}</p>}
            {writeFailed && (
              <p className="hp-field-error" role="alert">
                {t('hosted.businessDetails.saveFailed')}
              </p>
            )}
          </div>
        )}
      </Unfold>
    </div>
  );
}

function AccountText({ account }: { account: PaymentAccount }) {
  const { language } = useLanguage();
  return (
    <>
      {bankLabel(account, language)}{' '}
      <bdi dir="ltr" className="hp-account-tail">
        {hasFullDetails(account) ? [account.branchCode, account.accountNumber].filter(Boolean).join(' · ') : `••${account.tail}`}
      </bdi>
    </>
  );
}
