import { useState } from 'react';
import { ISRAELI_BANKS } from '../../../server/src/banking/israeli-banks';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { useLanguage } from '../../lib/i18n/core';
import { parseLegacyBankText } from '../../lib/banking/legacyBankText';
import { trackPortal } from '../analytics/portalAnalytics';
import { ApiError, apiErrorReason, type HostedProfile, type PaymentAccount } from '../api/client';
import { useAttemptKey } from '../data/attemptKey';
import { useCreatePaymentAccount, useUpdatePaymentAccount } from '../data/paymentAccountQueries';
import {
  EMPTY_TRANSFER_FORM,
  OTHER_BANK,
  TYPED_BANK,
  transferFormFor,
  bankLabel,
  formOfAccount,
  hasTransferErrors,
  transferFieldOfRefusal,
  transferFormErrors,
  transferFields,
  type TransferFieldError,
  type TransferForm,
} from '../data/transferRules';
import { TransferDetailsFields } from './TransferDetailsFields';

/** The add form's start from the retired free text box, when a business typed its account there. */
export function prefillOf(text: string, holder: string): TransferForm {
  const parsed = parseLegacyBankText(text);
  const israeli = ISRAELI_BANKS.some((bank) => bank.code === parsed.bankCode);
  return { ...EMPTY_TRANSFER_FORM, bank: israeli ? parsed.bankCode : '', branch: parsed.branchCode, account: parsed.accountNumber, iban: parsed.iban, holder };
}

/**
 * The form under a row (or under «+ Add account»): the printed account's Edit, another account's mark move (its number,
 * which must end in its last 4), or a new account. A new account is the printed one when none is; otherwise it is
 * saved by bank and last 4 digits only (the strict rule: only the printed account holds a number).
 */
export function AccountForm({ profile, account, mode, printed, holderDefault, prefill, onCancel, onDone }: { profile: HostedProfile; account: PaymentAccount | null; mode: 'mark' | 'edit' | 'add'; printed: PaymentAccount | null; holderDefault: string; prefill?: TransferForm; onCancel: () => void; onDone: (account?: PaymentAccount, moved?: boolean) => void }) {
  const { t, language } = useLanguage();
  const create = useCreatePaymentAccount(profile.id);
  const update = useUpdatePaymentAccount(profile.id);
  const attempt = useAttemptKey();
  const [form, setForm] = useState<TransferForm>(() => transferFormFor(profile, prefill ?? (account && mode === 'edit' ? formOfAccount(account, holderDefault) : { ...EMPTY_TRANSFER_FORM, holder: account?.holderName || holderDefault, ...(account ? { bank: account.bankCode ?? OTHER_BANK, bankName: account.bankName ?? '' } : {}) })));
  const [tail, setTail] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [serverField, setServerField] = useState<TransferFieldError | 'generic' | null>(null);
  const busy = create.isPending || update.isPending;
  const printsNew = mode === 'add' && printed === null;
  const otherOnly = mode === 'add' && printed !== null;
  const lastFour = account?.tail;
  const typed = form.bank === OTHER_BANK || form.bank === TYPED_BANK;
  const oldLine = printed && mode !== 'edit' ? t('hosted.businessDetails.clearsOld', { bank: bankLabel(printed, language, false), tail: printed.tail }) : mode === 'edit' && account ? t('hosted.businessDetails.clearsOld', { bank: bankLabel(account, language, false), tail: account.tail }) : null;

  const patch = (changes: Partial<TransferForm>) => {
    setForm((current) => ({ ...current, ...changes }));
    setServerField(null);
  };
  const fail = (error: unknown) => {
    if (error instanceof ApiError && error.status === 422) {
      const details = error.details as { field?: unknown } | null;
      setServerField(transferFieldOfRefusal(details?.field, apiErrorReason(error)));
    } else setServerField('generic');
  };

  const save = async () => {
    setServerField(null);
    if (otherOnly) {
      const code = form.bank && !typed ? form.bank : '';
      if (!form.bank || !/^\d{4}$/.test(tail) || (typed && !form.bankName.trim())) return setShowErrors(true);
      try {
        const body = { kind: 'BANK' as const, tail, ...(code ? { bankCode: code } : { bankName: form.bankName.trim() }) };
        const saved = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
        attempt.succeeded();
        void trackPortal('payment_account_added', { kind: 'bank', source: 'settings' });
        onDone(saved);
      } catch (error) {
        fail(error);
      }
      return;
    }
    if (hasTransferErrors(transferFormErrors(form, { ...(lastFour ? { tail: lastFour } : {}) }))) return setShowErrors(true);
    const fields = transferFields(form);
    try {
      if (account) {
        const body = mode === 'mark' ? { ...fields, onDocuments: true } : { ...fields };
        const saved = await update.mutateAsync({ accountId: account.id, version: account.version, body });
        onDone(saved, mode === 'mark' && printed !== null);
      } else {
        const body = { kind: 'BANK' as const, ...fields, ...(printsNew ? { onDocuments: true } : {}) };
        const saved = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
        attempt.succeeded();
        void trackPortal('payment_account_added', { kind: 'bank', source: 'settings' });
        onDone(saved);
      }
    } catch (error) {
      fail(error);
    }
  };
  const bankFixed = mode === 'mark' && account ? bankLabel(account, language) : undefined;
  return (
    <div className="hp-transfer-form" role="group" aria-label={t(mode === 'add' ? 'hosted.businessDetails.add' : 'hosted.businessDetails.printHere')}>
      {otherOnly ? (
        <>
          {form.bank !== TYPED_BANK && <div className="hp-field">
            <label htmlFor="hp-transfer-add-bank">{t('hosted.businessDetails.bank')}</label>
            <Select id="hp-transfer-add-bank" value={form.bank} invalid={showErrors && !form.bank} onChange={(e) => patch({ bank: e.target.value })}>
              <option value="" />
              {ISRAELI_BANKS.map((bank) => (
                <option key={bank.code} value={bank.code}>
                  {bank.names[language]} · {bank.code}
                </option>
              ))}
              <option value={OTHER_BANK}>{t('hosted.businessDetails.otherBank')}</option>
            </Select>
          </div>}
          {typed && (
            <div className="hp-field">
              <label htmlFor="hp-transfer-add-bank-name">{t(form.bank === TYPED_BANK ? 'hosted.businessDetails.bank' : 'hosted.businessDetails.otherBank')}</label>
              <input id="hp-transfer-add-bank-name" className="input" dir="auto" autoComplete="off" value={form.bankName} onChange={(e) => patch({ bankName: e.target.value })} />
            </div>
          )}
          <div className="hp-field">
            <label htmlFor="hp-transfer-add-tail">{t('hosted.paymentAccounts.last4')}</label>
            <input id="hp-transfer-add-tail" className={`input hp-mono ${showErrors && !/^\d{4}$/.test(tail) ? 'input-error' : ''}`} inputMode="numeric" dir="ltr" maxLength={4} autoComplete="off" value={tail} onChange={(e) => setTail(e.target.value.replace(/\D/g, ''))} />
          </div>
        </>
      ) : (
        <TransferDetailsFields value={form} onChange={patch} disabled={busy} showErrors={showErrors} serverField={serverField && serverField !== 'generic' ? serverField : null} {...(bankFixed !== undefined ? { fixedBank: bankFixed } : {})} {...(mode === 'mark' || mode === 'edit' ? (lastFour ? { tail: lastFour } : {}) : {})} />
      )}
      {oldLine && (mode === 'mark' || mode === 'edit') && <p className="hp-transfer-clears">{oldLine}</p>}
      {serverField === 'generic' && (
        <p className="hp-field-error" role="alert">
          {t('hosted.businessDetails.saveFailed')}
        </p>
      )}
      <div className="hp-account-actions">
        <Button type="button" size="sm" isLoading={busy} onClick={() => void save()}>
          {mode === 'mark' ? t('hosted.businessDetails.printHere') : mode === 'add' ? t('hosted.paymentAccounts.add') : t('common.save')}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </div>
  );
}
