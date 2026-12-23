import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { useLanguage, useT } from '../../lib/i18n/core';
import type { Language } from '../../lib/i18n/types';
import { api, ApiError, type Passkey, type Schemas } from '../api/client';
import { formatInstant } from '../format/dates';
import { StepUpFailureBanner, type RunFailure } from '../operator/OperatorStepUp';
import { prefetchStepUpOptions, stepUpWithPasskey } from '../operator/stepUp';
import { goToIdentityPage, maskEmail } from '../pages/auth/identity/identityPage';
import { meQuery } from '../session/me';
import { addPasskeyFlow, PASSKEYS_KEY, passkeysChanged } from '../passkeys/addPasskey';
import { ErrorIcon } from '../../components/icons/generated';
import { Drawer } from './Drawer';
import { QueryView } from './QueryView';
import { useToast } from './Toast';

/**
 * You › Account › Passkeys (MUT-115, DR2–DR7, DR11). The list (name, added, last used), Add a passkey, inline rename,
 * and an in-row Remove confirm (no window.confirm). Adding tries first; only a 403 RECENT_SIGN_IN_REQUIRED asks for the
 * password (DR6), and a wrong one counts toward the sign-in lockout like any other. Cancelling the system sheet shows
 * nothing. Names are the server's (provider or device, DR8), shown with dir="auto".
 *
 * MUT-370's seam: `addPasskeyFlow` (passkeys/addPasskey.ts) is the whole "add" ceremony with its outcomes, so the "suggest a passkey"
 * card after first sign-in can run the same flow without this drawer.
 *
 * MUT-415: `review` opens it as the step after a password change or a recovery: the intro says these passkeys still
 * sign in and to remove any the person doesn't recognise, and Done takes Add's place. The list is the same.
 *
 * BAR-38 (ADR-720): once the account is linked to a Barmajiyat account, these rows are the old, MTB3A ones (they cannot
 * move), Add a passkey opens the Barmajiyat page, and a Barmajiyat row with Manage sits under the list.
 *
 * MUT-459 (ADR-212): an operator never steps up with the password. When adding, renaming or removing meets 403
 * RECENT_SIGN_IN_REQUIRED `{ method: 'passkey' }`, Add becomes "Confirm with passkey": that tap runs the operator
 * step-up with one of their passkeys (a phone's over the QR code included), and the next tap adds. Two taps, so each
 * system sheet follows a tap of its own (Safari shows none otherwise).
 */
const FORM_ID = 'hosted-passkeys-step-up';
const NAME_MAX = 64;

type Banner = 'addFailed' | 'wrongPassword' | 'renameFailed' | 'removeFailed' | 'unreachable';

export function PasskeysDrawer({ onClose, review }: { onClose: () => void; review?: 'password' | 'recovery' | undefined }) {
  const t = useT();
  const { language } = useLanguage();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const ids = useId();
  const passkeys = useQuery({ queryKey: PASSKEYS_KEY, queryFn: ({ signal }) => api.listPasskeys(signal) });
  const [banner, setBanner] = useState<Banner | null>(null);
  const [stepUp, setStepUp] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [adding, setAdding] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [operatorConfirm, setOperatorConfirm] = useState(false);
  const [confirmFailure, setConfirmFailure] = useState<{ reason: RunFailure; error?: string } | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  const linked = passkeys.data?.barmajiyatLinked === true;
  const me = useQuery({ ...meQuery, enabled: linked });
  const limit = passkeys.data?.limit ?? 10;
  const atLimit = (passkeys.data?.items.length ?? 0) >= limit;

  useEffect(() => {
    if (stepUp) passwordRef.current?.focus();
  }, [stepUp]);

  /** The server wants this operator's passkey first: Add turns into "Confirm with passkey", its challenge fetched ahead. */
  function needsOperatorPasskey() {
    setBanner(null);
    setOperatorConfirm(true);
    prefetchStepUpOptions();
    addRef.current?.focus();
  }

  async function confirmWithPasskey() {
    if (adding) return;
    setBanner(null);
    setConfirmFailure(null);
    setAdding(true);
    const outcome = await stepUpWithPasskey();
    setAdding(false);
    if (outcome.kind === 'ok') {
      setOperatorConfirm(false);
      showToast(t('hosted.account.passkeys.operatorConfirmed'), { tone: 'info' });
      return;
    }
    if (outcome.kind !== 'cancelled') setConfirmFailure({ reason: outcome.kind, ...(outcome.error ? { error: outcome.error } : {}) });
  }

  async function add(event?: FormEvent) {
    event?.preventDefault();
    if (adding || atLimit) return;
    setBanner(null);
    setConfirmFailure(null);
    setAdding(true);
    const outcome = await addPasskeyFlow(stepUp ? password : undefined);
    setAdding(false);
    switch (outcome.kind) {
      case 'added':
        setStepUp(false);
        setPassword('');
        queryClient.setQueryData<Schemas['PasskeyList']>(PASSKEYS_KEY, (list) => (list ? { ...list, items: [...list.items, outcome.passkey] } : list));
        void passkeysChanged(queryClient);
        setFocusId(outcome.passkey.id);
        showToast(t('hosted.account.passkeys.added'), { tone: 'info' });
        return;
      case 'cancelled':
        return;
      case 'stepUp':
        setStepUp(true);
        return;
      case 'operatorPasskeyFirst':
        needsOperatorPasskey();
        return;
      case 'wrongPassword':
        setBanner('wrongPassword');
        setPassword('');
        passwordRef.current?.focus();
        return;
      case 'limit':
        void queryClient.invalidateQueries({ queryKey: PASSKEYS_KEY });
        return;
      case 'unreachable':
        setBanner('unreachable');
        return;
      case 'failed':
        setBanner('addFailed');
    }
  }

  const bannerId = `${ids}-banner`;
  const addLabel = operatorConfirm ? t('hosted.operator.stepUp.confirmWithPasskey') : stepUp ? t('hosted.account.passkeys.continue') : t('hosted.account.passkeys.add');

  return (
    <Drawer
      title={t('hosted.account.passkeys.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        review ? (
          <div className="drawer-footer-right">
            <Button ref={addRef} type="button" onClick={onClose}>
              {t('hosted.account.passkeys.done')}
            </Button>
          </div>
        ) : (
          <div className="drawer-footer-right">
            {atLimit && <p className="form-hint hp-passkey-limit">{t('hosted.account.passkeys.limit', { limit })}</p>}
            <Button
              ref={addRef}
              type={stepUp && !operatorConfirm ? 'submit' : 'button'}
              form={stepUp && !operatorConfirm ? FORM_ID : undefined}
              onClick={operatorConfirm ? () => void confirmWithPasskey() : stepUp ? undefined : linked ? () => goToIdentityPage({ mode: 'manage', add: 'passkey', locale: language }) : () => void add()}
              disabled={atLimit && !operatorConfirm}
              aria-disabled={adding || undefined}
              aria-busy={adding}
            >
              {addLabel}
            </Button>
          </div>
        )
      }
    >
      <p className="hp-muted hp-passkey-intro">{t(review ? `hosted.account.passkeys.review.${review}` : 'hosted.account.passkeys.intro')}</p>
      {banner && (
        <div className="hp-banner hp-banner-error" role="alert" id={bannerId}>
          <ErrorIcon className="hp-banner-icon" />
          <span>{t(BANNER_KEYS[banner])}</span>
        </div>
      )}
      {operatorConfirm && <p className="hp-passkey-stepup">{t('hosted.account.passkeys.operatorConfirm')}</p>}
      {confirmFailure && <StepUpFailureBanner failure={confirmFailure.reason} error={confirmFailure.error} />}
      <QueryView
        queries={[passkeys]}
        data={passkeys.data}
        isEmpty={(data) => data.items.length === 0}
        empty={
          <div className="hp-passkey-empty">
            <h3>{t('hosted.account.passkeys.emptyTitle')}</h3>
          </div>
        }
      >
        {(data) => (
          <ul className="hp-passkey-list">
            {data.items.map((passkey, index) => (
              <PasskeyRow
                key={passkey.id}
                passkey={passkey}
                old={linked}
                focus={focusId === passkey.id}
                onFocused={() => setFocusId(null)}
                onBanner={setBanner}
                onNeedsPasskey={needsOperatorPasskey}
                onRemoved={() => {
                  const next = data.items[index + 1] ?? data.items[index - 1];
                  if (next) setFocusId(next.id);
                  else addRef.current?.focus();
                }}
              />
            ))}
          </ul>
        )}
      </QueryView>
      {linked && (
        <div className="hp-passkey-row" role="group" aria-label={t('hosted.barmajiyat.title')}>
          <span className="hp-passkey-text">
            <span className="hp-passkey-name">{t('hosted.barmajiyat.title')}</span>
            <span className="hp-option-sub" dir="ltr">
              {me.data ? `${maskEmail(me.data.user.email)} · ` : ''}
              {t('hosted.barmajiyat.passkeys.linked')}
            </span>
          </span>
          <span className="hp-passkey-actions">
            <button type="button" className="hp-link-button press" onClick={() => goToIdentityPage({ mode: 'manage', locale: language })}>
              {t('hosted.barmajiyat.passkeys.manage')}
            </button>
          </span>
        </div>
      )}
      {stepUp && (
        <form id={FORM_ID} noValidate onSubmit={(e) => void add(e)} className="hp-passkey-stepup">
          <p>{t('hosted.account.passkeys.stepUp')}</p>
          <div className="form-group">
            <label className="form-label" htmlFor={`${ids}-password`}>
              {t('hosted.auth.password')}
            </label>
            <div className="hp-password">
              <input
                ref={passwordRef}
                id={`${ids}-password`}
                className="input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                dir="ltr"
                readOnly={adding}
                value={password}
                aria-describedby={banner ? bannerId : undefined}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button type="button" className="hp-password-toggle press" aria-pressed={showPassword} aria-controls={`${ids}-password`} onClick={() => setShowPassword((shown) => !shown)}>
                {t(showPassword ? 'hosted.auth.hide' : 'hosted.auth.show')}
              </button>
            </div>
          </div>
        </form>
      )}
    </Drawer>
  );
}

const BANNER_KEYS: Record<Banner, string> = {
  addFailed: 'hosted.account.passkeys.addFailed',
  wrongPassword: 'hosted.account.changePassword.wrongCurrent',
  renameFailed: 'hosted.account.passkeys.renameFailed',
  removeFailed: 'hosted.account.passkeys.removeFailed',
  unreachable: 'hosted.auth.unreachable',
};

/** MUT-459: an operator's rename or remove waits for their passkey step-up, as adding does. */
const asksForOperatorPasskey = (error: unknown) =>
  error instanceof ApiError && error.code === 'RECENT_SIGN_IN_REQUIRED' && (error.details as { method?: string } | null)?.method === 'passkey';

type RowMode = 'view' | 'rename' | 'confirm';

function PasskeyRow({
  passkey,
  old,
  focus,
  onFocused,
  onBanner,
  onNeedsPasskey,
  onRemoved,
}: {
  passkey: Passkey;
  /** BAR-38: this account is linked to Barmajiyat, so this row is the old one. */
  old: boolean;
  focus: boolean;
  onFocused: () => void;
  onBanner: (banner: Banner | null) => void;
  onNeedsPasskey: () => void;
  onRemoved: () => void;
}) {
  const t = useT();
  const { language } = useLanguage();
  const showToast = useToast();
  const queryClient = useQueryClient();
  const ids = useId();
  const [mode, setMode] = useState<RowMode>('view');
  const [name, setName] = useState(passkey.name);
  const [nameError, setNameError] = useState(false);
  const [busy, setBusy] = useState(false);
  const rowRef = useRef<HTMLLIElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!focus) return;
    rowRef.current?.focus();
    onFocused();
  }, [focus, onFocused]);
  useEffect(() => {
    if (mode === 'confirm') cancelRef.current?.focus();
    if (mode === 'rename') nameRef.current?.focus();
  }, [mode]);

  const meta = old ? `${metaLine(passkey, language, t)} · ${t('hosted.barmajiyat.passkeys.old')}` : metaLine(passkey, language, t);

  function cancel() {
    setMode('view');
    setName(passkey.name);
    setNameError(false);
    // DR11: cancelling the confirm returns to that row's Remove.
    requestAnimationFrame(() => removeRef.current?.focus());
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape' && mode !== 'view') {
      // Escape inside the confirm (or rename) cancels it before it can close the drawer.
      event.stopPropagation();
      cancel();
    }
  }

  async function saveName(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > NAME_MAX) {
      setNameError(true);
      return;
    }
    setBusy(true);
    onBanner(null);
    try {
      await api.renamePasskey(passkey.id, trimmed);
      await queryClient.invalidateQueries({ queryKey: PASSKEYS_KEY });
      setMode('view');
      showToast(t('hosted.account.passkeys.renamed'), { tone: 'info' });
    } catch (error) {
      if (error instanceof ApiError && error.status === 422) setNameError(true);
      else if (asksForOperatorPasskey(error)) onNeedsPasskey();
      else onBanner('renameFailed');
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    onBanner(null);
    try {
      await api.removePasskey(passkey.id);
      onRemoved();
      await passkeysChanged(queryClient);
      showToast(t('hosted.account.passkeys.removed'), { tone: 'info' });
    } catch (error) {
      if (asksForOperatorPasskey(error)) onNeedsPasskey();
      else onBanner('removeFailed');
      setBusy(false);
    }
  }

  return (
    <li ref={rowRef} className="hp-passkey-row" tabIndex={-1} aria-label={t('hosted.account.passkeys.rowLabel', { name: passkey.name, meta })} onKeyDown={onKeyDown}>
      {mode === 'rename' ? (
        <form className="hp-passkey-rename" noValidate onSubmit={(e) => void saveName(e)}>
          <label className="form-label" htmlFor={`${ids}-name`}>
            {t('hosted.account.passkeys.nameLabel')}
          </label>
          <input
            ref={nameRef}
            id={`${ids}-name`}
            className={`input ${nameError ? 'input-error' : ''}`}
            dir="auto"
            maxLength={NAME_MAX + 8}
            value={name}
            readOnly={busy}
            aria-invalid={nameError}
            aria-describedby={nameError ? `${ids}-name-error` : undefined}
            onChange={(e) => setName(e.target.value)}
          />
          {nameError && (
            <p className="form-error" id={`${ids}-name-error`}>
              {t('hosted.account.passkeys.nameInvalid', { max: NAME_MAX })}
            </p>
          )}
          <div className="hp-passkey-actions">
            <Button type="button" variant="secondary" size="sm" onClick={cancel}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" size="sm" aria-busy={busy} aria-disabled={busy || undefined}>
              {t('hosted.account.passkeys.save')}
            </Button>
          </div>
        </form>
      ) : mode === 'confirm' ? (
        <div className="hp-passkey-confirm" role="group" aria-labelledby={`${ids}-confirm`}>
          <p id={`${ids}-confirm`}>{t('hosted.account.passkeys.confirm', { name: passkey.name })}</p>
          <div className="hp-passkey-actions">
            <Button ref={cancelRef} type="button" variant="secondary" size="sm" onClick={cancel}>
              {t('common.cancel')}
            </Button>
            <Button type="button" variant="danger" size="sm" aria-busy={busy} disabled={busy} onClick={() => void remove()}>
              {t('hosted.account.passkeys.remove')}
            </Button>
          </div>
        </div>
      ) : (
        <>
          <span className="hp-passkey-text">
            <span className="hp-passkey-name" dir="auto">
              {passkey.name}
            </span>
            <span className="hp-option-sub">{meta}</span>
          </span>
          <span className="hp-passkey-actions">
            <button type="button" className="hp-link-button press" aria-label={t('hosted.account.passkeys.renameLabel', { name: passkey.name })} onClick={() => setMode('rename')}>
              {t('hosted.account.passkeys.rename')}
            </button>
            <button
              ref={removeRef}
              type="button"
              className="hp-link-button hp-danger press"
              aria-label={t('hosted.account.passkeys.removeLabel', { name: passkey.name })}
              onClick={() => setMode('confirm')}
            >
              {t('hosted.account.passkeys.remove')}
            </button>
          </span>
        </>
      )}
    </li>
  );
}

function sameLocalDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function metaLine(passkey: Passkey, language: Language, t: ReturnType<typeof useT>): string {
  const added = t('hosted.account.passkeys.addedOn', { date: formatInstant(passkey.createdAt, language) });
  if (!passkey.lastUsedAt) return `${added} · ${t('hosted.account.passkeys.neverUsed')}`;
  const used = new Date(passkey.lastUsedAt);
  const when = sameLocalDay(used, new Date()) ? t('hosted.account.passkeys.today') : formatInstant(passkey.lastUsedAt, language);
  return `${added} · ${t('hosted.account.passkeys.lastUsed', { when })}`;
}
