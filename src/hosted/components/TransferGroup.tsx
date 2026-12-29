import { useEffect, useState } from 'react';
import { ISRAELI_BANKS } from '../../../server/src/banking/israeli-banks';
import { Button } from '../../components/ui/Button';
import { Select } from '../../components/ui/Input';
import { useLanguage } from '../../lib/i18n/core';
import { parseLegacyBankText } from '../../lib/banking/legacyBankText';
import { trackPortal } from '../analytics/portalAnalytics';
import { ApiError, apiErrorReason, type HostedProfile, type PaymentAccount } from '../api/client';
import { useAttemptKey } from '../data/attemptKey';
import { useCreatePaymentAccount, usePaymentAccounts, useUpdatePaymentAccount } from '../data/paymentAccountQueries';
import { invoicingWorthAsking, useIssuer } from '../data/issuingQueries';
import { useUpdateProfile } from '../data/profileQueries';
import {
  EMPTY_TRANSFER_FORM,
  OTHER_BANK,
  TYPED_BANK,
  transferFormFor,
  answerOf,
  bankLabel,
  formOfAccount,
  hasFullDetails,
  hasTransferErrors,
  isPrinted,
  transferAccountsOf,
  transferFieldOfRefusal,
  transferFormErrors,
  transferFields,
  type TransferFieldError,
  type TransferForm,
} from '../data/transferRules';
import { useMe } from '../session/me';
import { TransferDetailsFields } from './TransferDetailsFields';
import { Unfold } from './Unfold';
import { RowGroup } from './YouRows';

/**
 * MUT-1578 (ADR-488, ux.md F3): Business details › «Bank transfer». The answer (Yes / No), the account printed on invoices
 * first and in full, every other bank account by bank and last 4 digits, «+ Add account». Strict mark move: «Print on
 * invoices» on another row asks that account's number (it must end in its last 4) and one PATCH moves the mark; the old
 * account keeps only its last 4, said in one line beside the button (no dialog). Owners and co-owners write; bookkeepers
 * read the printed account in full; accountants read bank and last 4 only. Everything but the group's own title is
 * absent while BUSINESS_DETAILS is off. Never a digit in an event.
 */

type Editing = { at: 'mark'; account: PaymentAccount } | { at: 'edit'; account: PaymentAccount } | { at: 'add' } | { at: 'legacy'; prefill: TransferForm } | null;

const FLASH_MS = 1200;

export function TransferGroup({ profile }: { profile: HostedProfile }) {
  const { t } = useLanguage();
  const me = useMe();
  const query = usePaymentAccounts(profile.id);
  const answer = useUpdateProfile(profile.id);
  const [editing, setEditing] = useState<Editing>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const owner = profile.role === 'OWNER' || (profile.role === null && profile.owned === true);
  const issuer = useIssuer(profile.id, invoicingWorthAsking(profile, me));
  const accounts = transferAccountsOf(query.data);
  const printed = accounts.find(isPrinted) ?? null;
  const legacyText = issuer.data?.bankDetails?.trim() ?? '';
  const asked = answerOf(profile);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flash]);

  const choose = (yes: boolean) => {
    if (asked === yes || answer.isPending) return;
    answer.mutate({ body: { customersPayByTransfer: yes }, version: profile.version }, { onSuccess: () => void trackPortal('business_details_answered', { pays_by_transfer: yes ? 'yes' : 'no', source: 'settings' }) });
  };
  const done = (account?: PaymentAccount, moved = false) => {
    setEditing(null);
    if (account) setFlash(account.id);
    if (moved) void trackPortal('payment_account_print_mark_moved', { from: 'settings' });
  };

  if (query.isLoading || query.isError) return null;
  const rows = asked === false ? null : accounts;
  const holderDefault = printed?.holderName || profile.name;

  return (
    <div className="hp-transfer-group">
      <RowGroup label={t('hosted.businessDetails.group')}>
        <div className="hp-transfer-answer" role="group" aria-label={t('hosted.businessDetails.question')}>
          {[true, false].map((yes) => (
            <button key={String(yes)} type="button" className="hp-segment press" aria-pressed={asked === yes} aria-busy={answer.isPending || undefined} disabled={!owner} onClick={() => choose(yes)}>
              {t(yes ? 'hosted.businessDetails.yes' : 'hosted.businessDetails.no')}
            </button>
          ))}
        </div>
        {answer.isError && (
          <p role="status" className="hp-you-row-note">
            {t('hosted.businessDetails.saveFailed')}
          </p>
        )}
        {rows && rows.map((account) => (
          <div key={account.id} className="hp-transfer-account" data-flash={flash === account.id || undefined}>
            <AccountRow account={account} owner={owner} printed={isPrinted(account)} onEdit={() => setEditing({ at: 'edit', account })} onMark={() => setEditing({ at: 'mark', account })} />
            <Unfold open={editing !== null && (editing.at === 'mark' || editing.at === 'edit') && editing.account.id === account.id}>
              {editing !== null && (editing.at === 'mark' || editing.at === 'edit') && editing.account.id === account.id && (
                <AccountForm key={`${editing.at}-${account.id}`} profile={profile} account={account} mode={editing.at} printed={printed} holderDefault={holderDefault} onCancel={() => setEditing(null)} onDone={done} />
              )}
            </Unfold>
          </div>
        ))}
        {rows && owner && !printed && legacyText && editing?.at !== 'legacy' && (
          <div className="hp-you-row hp-transfer-legacy">
            <span className="hp-you-row-text">
              <span className="hp-you-row-label">
                {t('hosted.businessDetails.legacyRow')}: <bdi>{legacyText}</bdi>
              </span>
            </span>
            <button type="button" className="hp-link-button" onClick={() => setEditing({ at: 'legacy', prefill: prefillOf(legacyText, holderDefault) })}>
              {t('hosted.businessDetails.legacyReview')}
            </button>
          </div>
        )}
        {rows && owner && (
          <div className="hp-transfer-add">
            <Unfold open={editing?.at === 'add' || editing?.at === 'legacy'}>
              {editing?.at === 'add' && <AccountForm key="add" profile={profile} account={null} mode="add" printed={printed} holderDefault={holderDefault} onCancel={() => setEditing(null)} onDone={done} />}
              {editing?.at === 'legacy' && <AccountForm key="legacy" profile={profile} account={null} mode="add" printed={printed} holderDefault={holderDefault} prefill={editing.prefill} onCancel={() => setEditing(null)} onDone={done} />}
            </Unfold>
            {editing?.at !== 'add' && editing?.at !== 'legacy' && (
              <button type="button" className="hp-you-row hp-you-row--action press" onClick={() => setEditing({ at: 'add' })}>
                <span className="hp-you-row-text">
                  <span className="hp-you-row-label">+ {t('hosted.businessDetails.add')}</span>
                </span>
              </button>
            )}
          </div>
        )}
      </RowGroup>
    </div>
  );
}

function prefillOf(text: string, holder: string): TransferForm {
  const parsed = parseLegacyBankText(text);
  const israeli = ISRAELI_BANKS.some((bank) => bank.code === parsed.bankCode);
  return { ...EMPTY_TRANSFER_FORM, bank: israeli ? parsed.bankCode : '', branch: parsed.branchCode, account: parsed.accountNumber, iban: parsed.iban, holder };
}

function AccountRow({ account, owner, printed, onEdit, onMark }: { account: PaymentAccount; owner: boolean; printed: boolean; onEdit: () => void; onMark: () => void }) {
  const { t, language } = useLanguage();
  const full = printed && hasFullDetails(account);
  return (
    <div className="hp-you-row hp-transfer-row-line">
      <span className="hp-you-row-text">
        <span className="hp-you-row-label">
          {bankLabel(account, language)}{' '}
          <bdi dir="ltr" className="hp-account-tail">
            {full ? [account.branchCode, account.accountNumber].filter(Boolean).join(' · ') : `••${account.tail}`}
          </bdi>
        </span>
        {printed && <small className="hp-transfer-mark">{t('hosted.businessDetails.printsMark')}</small>}
      </span>
      {owner && (
        <button type="button" className="hp-link-button hp-transfer-action" onClick={printed ? onEdit : onMark}>
          {printed ? t('hosted.paymentAccounts.edit') : t('hosted.businessDetails.printHere')}
        </button>
      )}
    </div>
  );
}

/**
 * The form under a row (or under «+ Add account»): the printed account's Edit, another account's mark move (its number,
 * which must end in its last 4), or a new account. A new account is the printed one when none is; otherwise it is
 * saved by bank and last 4 digits only (the strict rule: only the printed account holds a number).
 */
function AccountForm({ profile, account, mode, printed, holderDefault, prefill, onCancel, onDone }: { profile: HostedProfile; account: PaymentAccount | null; mode: 'mark' | 'edit' | 'add'; printed: PaymentAccount | null; holderDefault: string; prefill?: TransferForm; onCancel: () => void; onDone: (account?: PaymentAccount, moved?: boolean) => void }) {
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
  const archive = async () => {
    if (!account) return;
    try {
      onDone(await update.mutateAsync({ accountId: account.id, version: account.version, body: { archived: true } }));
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
        {mode === 'edit' && account && (
          <Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => void archive()}>
            {t('hosted.paymentAccounts.archive')}
          </Button>
        )}
      </div>
    </div>
  );
}
