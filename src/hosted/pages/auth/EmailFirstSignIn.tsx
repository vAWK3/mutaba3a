import { useId, type FormEvent, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import { PasskeyIcon } from '../../components/Icons';
import { EMAIL_SHAPE } from './selfService';

/**
 * MUT-2319 (epic MUT-2316, ADR-724, option C; flag `emailFirstSignIn`): the sign-in card's body. One email field; a valid
 * address reveals three equal buttons (Email code, Passkey, Password). Email code and Passkey act at once; Password opens
 * its field in the same card, with Forgot (recovery door) and "Another way" back to the buttons. There is no per-email
 * lookup, so all three always show and a method the account lacks answers like any wrong credential. SignInForm owns
 * the state, the ceremonies and the refusals; this is the card's markup.
 * With the Barmajiyat door open, "Continue with Barmajiyat" is the main button above the email, as on today's form
 * (ADR-720): it is the only way a person connects the account they already have.
 */
export type EmailFirstStep = 'choose' | 'password';

interface EmailFirstSignInProps {
  step: EmailFirstStep;
  email: string;
  onEmail: (value: string) => void;
  emailError?: string | undefined;
  emailRef: React.Ref<HTMLInputElement>;
  password: string;
  onPassword: (value: string) => void;
  passwordError?: string | undefined;
  passwordRef: React.Ref<HTMLInputElement>;
  showPassword: boolean;
  onShowPassword: (shown: boolean) => void;
  pending: boolean;
  /** The browser can offer passkeys in the field (conditional UI), as on today's form. */
  passkeySupported: boolean;
  passkeyPending: boolean;
  passwordPending: boolean;
  recoveryDoor: boolean;
  notice: ReactNode;
  onCode: () => void;
  onPasskey: () => void;
  onPasswordMethod: () => void;
  onSubmitPassword: (event: FormEvent) => void;
  onOtherWay: () => void;
  /** Absent = the Barmajiyat door is closed. */
  onBarmajiyat?: (() => void) | undefined;
}

export function EmailFirstSignIn({
  step,
  email,
  onEmail,
  emailError,
  emailRef,
  password,
  onPassword,
  passwordError,
  passwordRef,
  showPassword,
  onShowPassword,
  pending,
  passkeySupported,
  passkeyPending,
  passwordPending,
  recoveryDoor,
  notice,
  onCode,
  onPasskey,
  onPasswordMethod,
  onSubmitPassword,
  onOtherWay,
  onBarmajiyat,
}: EmailFirstSignInProps) {
  const t = useT();
  const ids = useId();
  const validEmail = EMAIL_SHAPE.test(email.trim());
  const typingEmail = step === 'choose';

  return (
    <form className="hp-card hp-signin-card" noValidate onSubmit={onSubmitPassword}>
      <h1>{t('hosted.auth.title')}</h1>
      {notice}

      {typingEmail && onBarmajiyat && (
        <>
          <button type="button" className="btn btn-primary btn-md hp-block" disabled={pending} onClick={onBarmajiyat}>
            <span>{t('hosted.barmajiyat.button')}</span>
          </button>
          <div className="hp-divider" role="separator">
            <span>{t('hosted.barmajiyat.or')}</span>
          </div>
        </>
      )}

      <div className="hp-field">
        <label htmlFor={`${ids}-email`}>{t('hosted.auth.email')}</label>
        <input
          ref={emailRef}
          id={`${ids}-email`}
          className={`input hp-ltr-input ${emailError ? 'input-error' : ''}`}
          type="email"
          inputMode="email"
          autoComplete={passkeySupported ? 'username webauthn' : 'username'}
          autoCapitalize="none"
          spellCheck={false}
          dir="ltr"
          autoFocus
          readOnly={pending || !typingEmail}
          value={email}
          aria-invalid={Boolean(emailError)}
          aria-describedby={emailError ? `${ids}-email-error` : undefined}
          onChange={(e) => onEmail(e.target.value)}
        />
        {emailError && (
          <p className="hp-field-error" id={`${ids}-email-error`}>
            {emailError}
          </p>
        )}
        {!typingEmail && (
          <p className="hp-help">
            <button type="button" className="hp-link-button press" disabled={pending} onClick={onOtherWay}>
              {t('hosted.auth.changeEmail')}
            </button>
          </p>
        )}
      </div>

      {typingEmail && validEmail && (
        <div className="hp-signin-methods" role="group" aria-label={t('hosted.auth.title')}>
          <button type="button" className={`btn ${onBarmajiyat ? 'btn-secondary' : 'btn-primary'} btn-md hp-block`} disabled={pending} onClick={onCode}>
            <span>{t('hosted.auth.method.code')}</span>
          </button>
          <button type="button" className="btn btn-secondary btn-md hp-block" disabled={pending} aria-busy={passkeyPending} onClick={onPasskey}>
            {passkeyPending ? <span className="btn-spinner hp-inline-spinner" aria-hidden="true" /> : <PasskeyIcon />}
            <span>{t('hosted.auth.method.passkey')}</span>
          </button>
          <button type="button" className="btn btn-secondary btn-md hp-block" disabled={pending} onClick={onPasswordMethod}>
            <span>{t('hosted.auth.password')}</span>
          </button>
        </div>
      )}

      {step === 'password' && (
        <>
          <div className="hp-field">
            <label htmlFor={`${ids}-password`}>{t('hosted.auth.password')}</label>
            <div className="hp-password">
              <input
                ref={passwordRef}
                id={`${ids}-password`}
                className={`input hp-ltr-input ${passwordError ? 'input-error' : ''}`}
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                dir="ltr"
                autoFocus
                readOnly={pending}
                value={password}
                aria-invalid={Boolean(passwordError)}
                aria-describedby={passwordError ? `${ids}-password-error` : undefined}
                onChange={(e) => onPassword(e.target.value)}
              />
              <button type="button" className="hp-password-toggle press" aria-pressed={showPassword} aria-controls={`${ids}-password`} onClick={() => onShowPassword(!showPassword)}>
                {t(showPassword ? 'hosted.auth.hide' : 'hosted.auth.show')}
              </button>
            </div>
            {passwordError && (
              <p className="hp-field-error" id={`${ids}-password-error`}>
                {passwordError}
              </p>
            )}
          </div>
          <button type="submit" className="btn btn-primary btn-md hp-block" disabled={pending} aria-busy={passwordPending}>
            {passwordPending && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
            <span>{t(passwordPending ? 'hosted.auth.submitting' : 'hosted.auth.submit')}</span>
          </button>
          <p className="hp-help">
            {recoveryDoor && <Link to="/recover">{t('hosted.auth.forgot')}</Link>}
            {recoveryDoor && <span aria-hidden="true"> · </span>}
            <button type="button" className="hp-link-button press" disabled={pending} onClick={onOtherWay}>
              {t('hosted.auth.otherWay')}
            </button>
          </p>
        </>
      )}
    </form>
  );
}
