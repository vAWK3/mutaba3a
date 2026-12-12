import { useState, type ReactNode } from 'react';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { DateInput } from '../../../components/ui/DateInput';
import { useLanguage } from '../../../lib/i18n/core';
import { isolate, isolateAmount } from '../../../lib/utils';
import type { ChequeDirection, Currency } from '../../api/client';
import { useSameCheques } from '../../data/chequeQueries';
import { usePaymentAccounts } from '../../data/paymentAccountQueries';
import { formatDecimal } from '../../format/DecimalAmount';
import { formatDay } from '../../format/dates';
import { amountDiffers, bankNameOfCode, isSameCheque, isUnlistedBank, payeeDiffers, withField, type ChequeDraft, type ChequeErrors, type ChequeField } from './chequeForm';
import './cheques.css';

export interface ChequeLineProps {
  draft: ChequeDraft;
  index: number;
  profileId: string;
  currency: Currency;
  errors?: ChequeErrors;
  /** The amount shows only where it can differ per cheque; one cheque on a payment takes the payment's amount. */
  onChange: (draft: ChequeDraft) => void;
  /** Absent where the line cannot be taken away (the review of one emailed cheque). */
  onRemove?: () => void;
  /** Opens the same cheque recorded before (the duplicate warning's Open). */
  onOpenDuplicate?: (chequeId: string, opens: { kind: 'BILL' | 'EXPENSE' | 'PAYMENT'; id: string } | null) => void;
  /** MUT-1424: a cheque the business pays with names its payee (not a drawer), says which account it is drawn on, and is checked against what is being paid. */
  direction?: ChequeDirection;
  compare?: ChequeCompare;
}

/** What a cheque the business pays with is held against: the amount being paid and the supplier. A difference warns and never blocks. */
export interface ChequeCompare {
  paying: string | null;
  supplier: string | null;
  /** The day it is handed over (the payment's date): a cheque dated after it is tagged Post-dated. */
  handedOn?: string;
  /** "Use ₪x": the payment takes the cheque's amount. */
  onUseAmount: (amount: string) => void;
}

/**
 * MUT-1415 (ux.md §13.2): one cheque. A clean read shows one line (number, due date, amount) and keeps its fields folded
 * under Details; only the fields the reader was unsure of open, marked Check this, and a typed cheque opens them all.
 * Each field a reading filled says "From the photo". A cheque already recorded warns, and never blocks. Shared with MUT-1424.
 */
export function ChequeLine({ draft, index, profileId, currency, errors = {}, onChange, onRemove, onOpenDuplicate, direction = 'RECEIVED', compare }: ChequeLineProps) {
  const { t, language } = useLanguage();
  const [detailsToggled, setDetailsToggled] = useState<boolean | null>(null);
  // The fields that opened as unsure stay open while the person fixes them (editing one drops its Check this, not the field).
  const [openedUnsure] = useState(() => draft.unsure);
  const typed = draft.read.length === 0;
  const hasErrors = Object.keys(errors).length > 0;
  // A typed cheque, a refused one and an opened Details show every field; a read one shows only what it was unsure of.
  const allOpen = typed || hasErrors || detailsToggled === true;
  const isShown = (name: ChequeField) => allOpen || openedUnsure.includes(name) || draft.unsure.includes(name);

  const bank = bankNameOfCode(draft.bankCode, language);
  // MUT-1825: a bank outside the Israeli list (or "Other bank") takes its name typed.
  const [otherBank, setOtherBank] = useState(() => draft.bankName !== '');
  const nameOpen = otherBank || draft.bankName !== '' || isUnlistedBank(draft.bankCode);
  const sameKey =
    /^\d{1,3}$/.test(draft.bankCode.trim()) && /^\d{1,5}$/.test(draft.branch.trim()) && /^\d{1,10}$/.test(draft.number.trim())
      ? { bankCode: draft.bankCode.trim(), branch: draft.branch.trim(), number: draft.number.trim() }
      : null;
  const same = useSameCheques(profileId, sameKey);
  const duplicate = same.data?.find((row) => isSameCheque(draft, row));

  const set = (field: ChequeField) => (value: string) => onChange(withField(draft, field, value));
  const id = (field: ChequeField) => `hp-cheque-${draft.key}-${field}`;
  const issued = direction === 'ISSUED';
  const label = (field: ChequeField) => t(field === 'drawerName' && issued ? 'hosted.cheques.fields.payeeName' : `hosted.cheques.fields.${field}`);
  const accounts = usePaymentAccounts(profileId, issued && draft.account.trim() !== '').data;
  const tail = draft.account.replace(/\D/g, '').slice(-4);
  const ownAccount = issued && tail.length > 0 ? accounts?.find((a) => a.id === draft.paymentAccountId || (a.kind === 'BANK' && a.tail === tail && (!a.bankCode || a.bankCode.replace(/^0+/, '') === draft.bankCode.trim().replace(/^0+/, '')))) : undefined;
  const fromLine = issued && tail.length > 0 ? `${bank ?? draft.bankCode} •••• ${tail}` : null;
  const amountSays = issued && compare?.paying ? amountDiffers(draft, compare.paying, currency) : null;
  const payeeSays = issued && compare?.supplier ? payeeDiffers(draft, compare.supplier) : null;

  const field = (name: ChequeField, control: (props: { id: string; invalid: boolean }) => ReactNode) => {
    if (!isShown(name)) return null;
    const unsure = draft.unsure.includes(name);
    const error = errors[name];
    return (
      <div className="hp-cheque-field" key={name} data-unsure={unsure || undefined}>
        <label htmlFor={id(name)}>
          {label(name)}
          {unsure && <span className="hp-cheque-check">{t('hosted.cheques.checkThis')}</span>}
          {!unsure && draft.read.includes(name) && !draft.edited.includes(name) && <span className="hp-cheque-mark">{t('hosted.cheques.fromPhoto')}</span>}
        </label>
        {control({ id: id(name), invalid: !!error })}
        {name === 'bankCode' && bank && <span className="hp-cheque-bank">{bank}</span>}
        {error && <p className="form-error">{t(error)}</p>}
      </div>
    );
  };
  const text = (name: ChequeField, extra: { inputMode?: 'numeric' | 'decimal'; maxLength?: number } = {}) =>
    field(name, ({ id: inputId, invalid }) => (
      <input id={inputId} type="text" dir="ltr" className="input" autoComplete="off" aria-invalid={invalid || undefined} value={draft[name]} onChange={(event) => set(name)(event.target.value)} {...extra} />
    ));

  const amountShown = (() => {
    const text = draft.amount.trim();
    return text ? isolateAmount(formatDecimal(text, currency, language)) : null;
  })();

  return (
    <li className="hp-cheque-line" data-testid={`cheque-line-${index}`} data-photo={draft.photoUrl ? '' : undefined} data-fresh={draft.read.length > 0 || undefined}>
      <div className="hp-cheque-head">
        {draft.photoUrl && <img className="hp-cheque-thumb" src={draft.photoUrl} alt="" width={56} height={32} />}
        <div className="hp-cheque-head-main">
          <strong>
            {t('hosted.cheques.cheque')} {draft.number ? <bdi dir="ltr">{draft.number}</bdi> : '—'}
          </strong>
          {compare?.handedOn && draft.maturityOn > compare.handedOn && (
            <span>
              <Badge variant="info" size="sm">
                {t('hosted.cheques.postDated')}
              </Badge>
            </span>
          )}
          <span className="hp-cheque-detail">{[draft.maturityOn ? formatDay(draft.maturityOn, language) : null, amountShown].filter(Boolean).join(' · ')}</span>
        </div>
        {onRemove && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove} aria-label={t('hosted.cheques.remove', { number: isolate(draft.number || String(index + 1)) })}>
            {t('hosted.cheques.removeShort')}
          </Button>
        )}
      </div>
      {draft.photoUrl && <img className="hp-cheque-photo" src={draft.photoUrl} alt={t('hosted.cheques.photoAlt')} />}
      {draft.failed && (
        <p className="hp-cheque-notice" role="status">
          {t('hosted.cheques.readFailed')}
        </p>
      )}
      {duplicate && (
        <p className="hp-cheque-notice" role="status" data-testid="cheque-duplicate">
          <span>{t('hosted.cheques.duplicate', { date: formatDay(duplicate.createdAt.slice(0, 10), language) })}</span>
          {onOpenDuplicate && (
            <Button type="button" variant="secondary" size="sm" onClick={() => onOpenDuplicate(duplicate.id, duplicate.opens)}>
              {t('hosted.cheques.open')}
            </Button>
          )}
        </p>
      )}
      {fromLine && accounts && (
        <p className="hp-cheque-detail" data-testid="cheque-from">
          {t(ownAccount ? 'hosted.cheques.from' : 'hosted.cheques.newAccount', { account: isolate(fromLine) })}
        </p>
      )}
      {amountSays && (
        <p className="hp-cheque-notice" role="status" data-testid="cheque-amount-differs">
          <span>{t('hosted.cheques.amountDiffers', { amount: isolateAmount(formatDecimal(amountSays, currency, language)) })}</span>
          <Button type="button" variant="secondary" size="sm" onClick={() => compare?.onUseAmount(amountSays)}>
            {t('hosted.cheques.useAmount', { amount: isolateAmount(formatDecimal(amountSays, currency, language)) })}
          </Button>
        </p>
      )}
      {payeeSays && (
        <p className="hp-cheque-notice" role="status" data-testid="cheque-payee-differs">
          {t('hosted.cheques.payeeDiffers', { name: isolate(payeeSays) })}
        </p>
      )}
      <div className="hp-cheque-fields">
        {text('number', { inputMode: 'numeric', maxLength: 14 })}
        {text('bankCode', { inputMode: 'numeric', maxLength: 5 })}
        {nameOpen
          ? isShown('bankCode') && (
              <div className="hp-cheque-field" key="bankName">
                <label htmlFor={id('bankName')}>{label('bankName')}</label>
                <input id={id('bankName')} type="text" className="input" maxLength={60} autoComplete="off" value={draft.bankName} onChange={(event) => set('bankName')(event.target.value)} data-testid="cheque-bank-name" />
                {errors.bankName && <p className="form-error">{t(errors.bankName)}</p>}
              </div>
            )
          : isShown('bankCode') && (
              <button type="button" className="hp-cheque-link" onClick={() => setOtherBank(true)} data-testid="cheque-other-bank">
                {t('hosted.cheques.otherBank')}
              </button>
            )}
        {text('branch', { inputMode: 'numeric', maxLength: 8 })}
        {text('account', { inputMode: 'numeric', maxLength: 30 })}
        {field('maturityOn', ({ id: inputId, invalid }) => (
          <DateInput id={inputId} className="input" aria-invalid={invalid || undefined} value={draft.maturityOn} onChange={(event) => set('maturityOn')(event.target.value)} />
        ))}
        {text('amount', { inputMode: 'decimal' })}
        {field('drawerName', ({ id: inputId }) => <input id={inputId} type="text" className="input" maxLength={80} autoComplete="off" value={draft.drawerName} onChange={(event) => set('drawerName')(event.target.value)} />)}
      </div>
      {!typed && !hasErrors && (
        <button type="button" className="form-disclosure" aria-expanded={detailsToggled === true} onClick={() => setDetailsToggled(detailsToggled !== true)}>
          <svg className="form-disclosure-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m9 5 7 7-7 7" />
          </svg>
          <span className="form-disclosure-label">{t('hosted.cheques.details')}</span>
        </button>
      )}
    </li>
  );
}
