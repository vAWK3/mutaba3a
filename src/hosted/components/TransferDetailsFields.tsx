import { useId, useState } from 'react';
import { Select } from '../../components/ui/Input';
import { useLanguage } from '../../lib/i18n/core';
import { ISRAELI_BANKS } from '../../../server/src/banking/israeli-banks';
import { OTHER_BANK, TYPED_BANK, transferFormErrors, type TransferFieldError, type TransferForm } from '../data/transferRules';
import { Unfold } from './Unfold';

/**
 * MUT-1578 (ADR-488): the fields of one bank account's transfer details: the bank (the Israeli list by code, or "Other
 * bank" typed), the branch, the account number, the holder and, behind "+ IBAN", the IBAN. Shared by sign-up, New
 * profile, Business details and (MUT-1580) the issue drawer. It checks as the server does (the shared validator) when a
 * field is left, and on every field once `showErrors` is set (Continue pressed). `fixedBank` is a saved account's bank:
 * shown, not editable, and the number must end in `tail`. `serverField` carries a 422's field. Digits sit in a
 * left-to-right run in the mono face and are never sent anywhere but the account's own write.
 */
export interface TransferDetailsFieldsProps {
  value: TransferForm;
  onChange: (patch: Partial<TransferForm>) => void;
  disabled?: boolean;
  showErrors?: boolean;
  serverField?: TransferFieldError | null;
  fixedBank?: string;
  tail?: string;
  /** Names the holder field's first focus target by the caller; defaults to none. */
  autoFocus?: boolean;
}

export function TransferDetailsFields({ value, onChange, disabled = false, showErrors = false, serverField = null, fixedBank, tail, autoFocus = false }: TransferDetailsFieldsProps) {
  const { t, language } = useLanguage();
  const ids = useId();
  const [touched, setTouched] = useState<Partial<Record<TransferFieldError, true>>>({});
  // MUT-2420: outside the bank list the bank is a name, there is no branch, and the IBAN is asked straight away.
  const typedBank = value.bank === TYPED_BANK;
  const [ibanOpen, setIbanOpen] = useState(value.iban !== '' || typedBank);
  const errors = transferFormErrors(value, { required: showErrors, ...(tail ? { tail } : {}) });
  const shown = (field: TransferFieldError) => (showErrors || touched[field] || serverField === field) && (errors[field] || serverField === field);
  const touch = (field: TransferFieldError) => () => setTouched((current) => ({ ...current, [field]: true }));
  const message = (field: TransferFieldError) => (shown(field) ? <p className="hp-field-error" id={`${ids}-${field}-error`}>{t(`hosted.businessDetails.errors.${field === 'bankName' ? 'bank' : field}`, { tail: tail ?? '' })}</p> : null);
  const bad = (field: TransferFieldError) => (shown(field) ? { 'aria-invalid': true, 'aria-describedby': `${ids}-${field}-error` } : {});
  const digits = (field: 'branch' | 'account') => (event: { target: { value: string } }) => onChange({ [field]: event.target.value.replace(/[^\d\s.-]/g, '') });

  return (
    <div className="hp-transfer-fields">
      <div className="hp-field">
        <label htmlFor={`${ids}-bank`}>{t('hosted.businessDetails.bank')}</label>
        {fixedBank !== undefined ? (
          <p className="hp-transfer-fixed" id={`${ids}-bank`}>
            {fixedBank}
          </p>
        ) : typedBank ? (
          <input id={`${ids}-bank`} className={`input ${shown('bankName') ? 'input-error' : ''}`} type="text" name="transfer-bank-name" dir="auto" autoComplete="off" readOnly={disabled} value={value.bankName} onChange={(e) => onChange({ bankName: e.target.value })} onBlur={touch('bankName')} {...bad('bankName')} />
        ) : (
          <Select id={`${ids}-bank`} name="transfer-bank" disabled={disabled} value={value.bank} invalid={Boolean(shown('bank'))} onChange={(e) => onChange({ bank: e.target.value })} onBlur={touch('bank')} {...bad('bank')}>
            <option value="" />
            {ISRAELI_BANKS.map((bank) => (
              <option key={bank.code} value={bank.code}>
                {bank.names[language]} · {bank.code}
              </option>
            ))}
            <option value={OTHER_BANK}>{t('hosted.businessDetails.otherBank')}</option>
          </Select>
        )}
        {message('bank')}
        {typedBank && message('bankName')}
      </div>
      {fixedBank === undefined && value.bank === OTHER_BANK && (
        <div className="hp-field">
          <label htmlFor={`${ids}-bank-name`}>{t('hosted.businessDetails.otherBank')}</label>
          <input id={`${ids}-bank-name`} className={`input ${shown('bankName') ? 'input-error' : ''}`} type="text" name="transfer-bank-name" dir="auto" autoComplete="off" readOnly={disabled} value={value.bankName} onChange={(e) => onChange({ bankName: e.target.value })} onBlur={touch('bankName')} {...bad('bankName')} />
          {message('bankName')}
        </div>
      )}
      <div className="hp-transfer-row">
        {!typedBank && <div className="hp-field">
          <label htmlFor={`${ids}-branch`}>{t('hosted.businessDetails.branch')}</label>
          <input id={`${ids}-branch`} className={`input hp-mono ${shown('branch') ? 'input-error' : ''}`} type="text" name="transfer-branch" inputMode="numeric" dir="ltr" autoComplete="off" readOnly={disabled} autoFocus={autoFocus} value={value.branch} onChange={digits('branch')} onBlur={touch('branch')} {...bad('branch')} />
          {message('branch')}
        </div>}
        <div className="hp-field">
          <label htmlFor={`${ids}-account`}>{t('hosted.businessDetails.account')}</label>
          <input id={`${ids}-account`} className={`input hp-mono ${shown('account') || shown('tail') ? 'input-error' : ''}`} type="text" name="transfer-account" inputMode="numeric" dir="ltr" autoComplete="off" readOnly={disabled} autoFocus={autoFocus && typedBank} value={value.account} onChange={digits('account')} onBlur={touch('account')} {...(shown('tail') ? { 'aria-invalid': true, 'aria-describedby': `${ids}-tail-error` } : bad('account'))} />
          {message('account')}
          {!shown('account') && message('tail')}
        </div>
      </div>
      <div className="hp-field">
        <label htmlFor={`${ids}-holder`}>{t('hosted.businessDetails.holder')}</label>
        <input id={`${ids}-holder`} className="input" type="text" name="transfer-holder" dir="auto" autoComplete="off" readOnly={disabled} value={value.holder} onChange={(e) => onChange({ holder: e.target.value })} />
      </div>
      {!ibanOpen && (
        <button type="button" className="hp-link-button hp-transfer-iban-add" disabled={disabled} aria-expanded={false} onClick={() => setIbanOpen(true)}>
          {t('hosted.businessDetails.addIban')}
        </button>
      )}
      <Unfold open={ibanOpen}>
        <div className="hp-field">
          <label htmlFor={`${ids}-iban`}>{t('hosted.businessDetails.iban')}</label>
          <input id={`${ids}-iban`} className={`input hp-mono ${shown('iban') ? 'input-error' : ''}`} type="text" name="transfer-iban" dir="ltr" autoCapitalize="characters" autoComplete="off" readOnly={disabled} value={value.iban} onChange={(e) => onChange({ iban: e.target.value })} onBlur={touch('iban')} {...bad('iban')} />
          {message('iban')}
        </div>
      </Unfold>
    </div>
  );
}
