import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ApiError, apiErrorReason, type PaymentAccount, type PaymentAccountKind } from '../../api/client';
import { useAttemptKey } from '../../data/attemptKey';
import { accountFormError, accountName, accountRefusalField, livePaymentAccounts, preselectAccount, type Preselected } from '../../data/paymentAccountRules';
import { useCreatePaymentAccount, usePaymentAccounts, useUpdatePaymentAccount } from '../../data/paymentAccountQueries';
import { useStatementsAvailability } from '../../data/bankStatementQueries';
import { dayChoice } from '../../data/statementRows';
import { useSetStatementDay } from '../../data/statementScheduleQueries';
import { StatementDay } from '../../pages/home/add/StatementDay';
import { offers } from '../../data/jurisdiction';
import { useOptionalProfile } from '../../session/me';

/**
 * MUT-1473 (ADR-482, pick B): the one quiet line after Card or Bank transfer, "Isracard •••• 4417 · Change". Change opens a
 * short list (the chosen one marked, Edit per row, + Add); Add and Edit open in place of the list, inside the form that
 * hosts the line (never a settings page). With no account of the kind the line is the Add link. A person who may not
 * manage accounts (a firm submitter) picks from the list and never sees Add or Edit. The digits are always the last 4,
 * set in `<bdi dir="ltr">` so they never flip in right-to-left text. Nothing here sends the digits to analytics.
 */
export interface PaymentAccountLineProps {
  profileId: string;
  kind: PaymentAccountKind;
  /** The chosen account's id; null = none (the host sends nothing and the server takes the kind's default). */
  value: string | null;
  onChange: (accountId: string | null) => void;
  canManage: boolean;
  surface: 'expense' | 'review' | 'bill' | 'income' | 'statement';
  /** The vendor's last account ("As last time"), when the host knows it. */
  lastAccountId?: string | null;
  /** Income reads "Into Leumi •••• 5521" instead of the bare account. */
  into?: boolean;
  disabled?: boolean;
  /** A statement is linked by the reader or the person, never by a guess: no default is chosen for it. */
  preselect?: boolean;
  /** The list is open at once ("Which card?"). */
  startOpen?: boolean;
}

type Mode = { at: 'line' } | { at: 'list' } | { at: 'add' } | { at: 'edit'; account: PaymentAccount };

export function PaymentAccountLine({ profileId, kind, value, onChange, canManage, surface, lastAccountId, into = false, disabled = false, preselect = true, startOpen = false }: PaymentAccountLineProps) {
  const { t } = useLanguage();
  const query = usePaymentAccounts(profileId);
  const accounts = livePaymentAccounts(query.data, kind);
  const [mode, setMode] = useState<Mode>(startOpen ? { at: 'list' } : { at: 'line' });
  const [source, setSource] = useState<Preselected>('none');
  const chosen = useRef(false);

  // The pre-chosen account, once the list is known and while nobody chose: the vendor's last, the default, the only one.
  useEffect(() => {
    if (!preselect || !query.data || chosen.current) return;
    const pre = preselectAccount(accounts, lastAccountId);
    setSource(pre.source);
    if (pre.account && value !== pre.account.id) onChange(pre.account.id);
    if (!pre.account && value !== null) onChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data, kind, lastAccountId]);

  const kindWord = t(kind === 'CARD' ? 'hosted.paymentAccounts.card' : 'hosted.paymentAccounts.account');
  const current = accounts.find((a) => a.id === value) ?? null;
  const pick = (account: PaymentAccount) => {
    chosen.current = true;
    void trackPortal('payment_account_picked', { kind: kind.toLowerCase(), place: surface, preselected: source });
    onChange(account.id);
    setMode({ at: 'line' });
  };
  const nameOf = (a: PaymentAccount) => (
    <>
      {accountName(a, kindWord)} <bdi dir="ltr" className="hp-account-tail">•••• {a.tail}</bdi>
    </>
  );
  const addLabel = t(kind === 'CARD' ? 'hosted.paymentAccounts.addCard' : 'hosted.paymentAccounts.addBank');

  if (query.isLoading || query.isError) return null;
  if (mode.at === 'add' || mode.at === 'edit') {
    return (
      <AccountPane
        key={mode.at === 'edit' ? mode.account.id : 'add'}
        profileId={profileId}
        kind={kind}
        account={mode.at === 'edit' ? mode.account : null}
        first={accounts.length === 0}
        onDone={(account) => {
          if (account) {
            chosen.current = true;
            onChange(account.archived ? null : account.id);
          }
          setMode({ at: 'line' });
        }}
        onCancel={() => setMode({ at: 'line' })}
      />
    );
  }
  if (accounts.length === 0) {
    return canManage ? (
      <p className="hp-account-line">
        <button type="button" className="hp-link-button" disabled={disabled} onClick={() => setMode({ at: 'add' })}>
          + {addLabel}
        </button>
      </p>
    ) : null;
  }
  return (
    <div className="hp-account-line" aria-live="polite">
      <p>
        {into && <span>{t('hosted.paymentAccounts.intoWord')} </span>}
        {current ? nameOf(current) : <span>{kindWord}</span>}
        {current && !into && source === 'vendor' && value === current.id && <span className="hp-account-tag"> · {t('hosted.paymentAccounts.asLast')}</span>}
        {accounts.length > 1 || canManage ? (
          <>
            {' · '}
            <button type="button" className="hp-link-button" disabled={disabled} aria-expanded={mode.at === 'list'} onClick={() => setMode(mode.at === 'list' ? { at: 'line' } : { at: 'list' })}>
              {t('hosted.paymentAccounts.change')}
            </button>
          </>
        ) : null}
      </p>
      {mode.at === 'list' && (
        <ul className="hp-account-list" aria-label={kindWord}>
          {accounts.map((a) => (
            <li key={a.id}>
              <button type="button" className="hp-account-row press" aria-pressed={a.id === value} onClick={() => pick(a)}>
                {nameOf(a)}
                {a.isDefault && <span className="hp-account-tag"> · {t('hosted.paymentAccounts.default')}</span>}
              </button>
              {canManage && (
                <button type="button" className="hp-link-button" onClick={() => setMode({ at: 'edit', account: a })}>
                  {t('hosted.paymentAccounts.edit')}
                </button>
              )}
            </li>
          ))}
          {canManage && (
            <li>
              <button type="button" className="hp-link-button" onClick={() => setMode({ at: 'add' })}>
                + {addLabel}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}

/** Add (four digits, bank code, name, default) and Edit (name, default, Archive): one small form in place of the list. */
export function AccountPane({ profileId, kind, account, first, onDone, onCancel }: { profileId: string; kind: PaymentAccountKind; account: PaymentAccount | null; first: boolean; onDone: (account: PaymentAccount | null) => void; onCancel: () => void }) {
  const { t } = useLanguage();
  const profile = useOptionalProfile();
  const create = useCreatePaymentAccount(profileId);
  const update = useUpdatePaymentAccount(profileId);
  const attempt = useAttemptKey();
  // MUT-2090: the statement day saves on its own press, so the version Save sends is the newest one the list holds.
  const latest = usePaymentAccounts(profileId).data?.find((a) => a.id === account?.id);
  const statementsOn = useStatementsAvailability(profileId).availability === 'on';
  const setDay = useSetStatementDay(profileId);
  const [day, setDayShown] = useState<number | null | undefined>(undefined);
  const chosenDay = day === undefined ? (latest?.statementDay ?? account?.statementDay ?? null) : day;
  const pickDay = (next: number | null) => {
    if (!account) return;
    setDay.mutate(
      { accountId: account.id, day: next },
      {
        onSuccess: () => {
          setDayShown(next);
          void trackPortal('statement_day_set', { source_before: chosenDay === null ? 'auto' : 'chosen', to: dayChoice(next) });
        },
        onError: () => setError('generic'),
      },
    );
  };
  const [tail, setTail] = useState(account?.tail ?? '');
  const [label, setLabel] = useState(account?.label ?? '');
  const [bankCode, setBankCode] = useState(account?.bankCode ?? '');
  const [isDefault, setIsDefault] = useState(account?.isDefault ?? first);
  const [error, setError] = useState<ReturnType<typeof accountRefusalField> | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const busy = create.isPending || update.isPending;
  const local = account ? null : accountFormError({ kind, tail, label, bankCode });
  const localEdit = account ? accountFormError({ kind, tail: account.tail, label, bankCode }) : null;
  const shown = submitted ? (error ?? local ?? localEdit) : error;

  const fail = (e: unknown) => setError(e instanceof ApiError ? accountRefusalField(apiErrorReason(e)) : 'generic');
  const save = async () => {
    setSubmitted(true);
    setError(null);
    if (local || localEdit) return;
    try {
      if (account) {
        const saved = await update.mutateAsync({ accountId: account.id, version: latest?.version ?? account.version, body: { label: label.trim() || null, ...(kind === 'BANK' ? { bankCode: bankCode || null } : {}), isDefault } });
        onDone(saved);
      } else {
        const body = { kind, tail, ...(label.trim() ? { label: label.trim() } : {}), ...(kind === 'BANK' && bankCode ? { bankCode } : {}), ...(isDefault ? { isDefault: true } : {}) };
        const saved = await create.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
        attempt.succeeded();
        void trackPortal('payment_account_added', { kind: kind.toLowerCase(), source: 'inline' });
        onDone(saved);
      }
    } catch (e) {
      fail(e);
    }
  };
  const archive = async () => {
    if (!account) return;
    try {
      onDone(await update.mutateAsync({ accountId: account.id, version: latest?.version ?? account.version, body: { archived: true } }));
    } catch (e) {
      fail(e);
    }
  };
  const message = (field: typeof shown) => (field ? t(`hosted.paymentAccounts.errors.${field}`) : null);

  return (
    <div className="hp-account-pane" role="group" aria-label={t(account ? 'hosted.paymentAccounts.edit' : kind === 'CARD' ? 'hosted.paymentAccounts.addCard' : 'hosted.paymentAccounts.addBank')}>
      {!account && (
        <div className="form-group">
          <label className="form-label" htmlFor="hp-account-tail">
            {t('hosted.paymentAccounts.last4')}
          </label>
          <input id="hp-account-tail" className={`input ${shown === 'tail' ? 'input-error' : ''}`} inputMode="numeric" dir="ltr" maxLength={4} autoComplete="off" value={tail} onChange={(e) => setTail(e.target.value.replace(/\D/g, ''))} />
          {shown === 'tail' && <p className="form-error">{message('tail')}</p>}
        </div>
      )}
      {kind === 'BANK' && offers(profile, 'BANK_LIST') && (
        <div className="form-group">
          <label className="form-label" htmlFor="hp-account-bank">
            {t('hosted.paymentAccounts.bankCode')}
          </label>
          <input id="hp-account-bank" className="input" inputMode="numeric" dir="ltr" maxLength={3} autoComplete="off" value={bankCode} onChange={(e) => setBankCode(e.target.value.replace(/\D/g, ''))} />
          {shown === 'bankCode' && <p className="form-error">{message('bankCode')}</p>}
        </div>
      )}
      <div className="form-group">
        <label className="form-label" htmlFor="hp-account-name">
          {t('hosted.paymentAccounts.name')}
        </label>
        <input id="hp-account-name" className={`input ${shown === 'labelNumber' || shown === 'label' ? 'input-error' : ''}`} dir="auto" autoComplete="off" value={label} onChange={(e) => setLabel(e.target.value)} />
        {(shown === 'labelNumber' || shown === 'label') && <p className="form-error">{message(shown)}</p>}
      </div>
      {account && statementsOn && <StatementDay chosen={chosenDay} pending={setDay.isPending} onPick={pickDay} focusFirst={false} />}
      <label className="hp-account-default">
        <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} /> {t('hosted.paymentAccounts.default')}
      </label>
      {(shown === 'duplicate' || shown === 'generic') && (
        <p className="form-error" role="alert">
          {message(shown)}
        </p>
      )}
      <div className="hp-account-actions">
        <Button type="button" size="sm" isLoading={busy} onClick={() => void save()}>
          {t(account ? 'common.save' : 'hosted.paymentAccounts.add')}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        {account && (
          <Button type="button" size="sm" variant="danger" disabled={busy} onClick={() => void archive()}>
            {t('hosted.paymentAccounts.archive')}
          </Button>
        )}
      </div>
    </div>
  );
}
