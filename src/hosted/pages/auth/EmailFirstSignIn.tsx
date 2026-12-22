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
}

export function EmailFirstSignIn(props: EmailFirstSignInProps) {
  const t = useT();
  const ids = useId();
  const { step, pending } = props;
  const validEmail = EMAIL_SHAPE.test(props.email.trim());
  const typingEmail = step === 'choose';

  return (
    <form className="hp-card hp-signin-card" noValidate onSubmit={props.onSubmitPassword}>
      <h1>{t('hosted.auth.title')}</h1>
      {props.notice}

      <div className="hp-field">
        <label htmlFor={`${ids}-email`}>{t('hosted.auth.email')}</label>
        <input
          ref={props.emailRef}
          id={`${ids}-email`}
          className={`input hp-ltr-input ${props.emailError ? 'input-error' : ''}`}
          type="email"
          inputMode="email"
          autoComplete={props.passkeySupported ? 'username webauthn' : 'username'}
          autoCapitalize="none"
          spellCheck={false}
          dir="ltr"
          autoFocus
          readOnly={pending || !typingEmail}
          value={props.email}
          aria-invalid={Boolean(props.emailError)}
          aria-describedby={props.emailError ? `${ids}-email-error` : undefined}
          onChange={(e) => props.onEmail(e.target.value)}
        />
        {props.emailError && (
          <p className="hp-field-error" id={`${ids}-email-error`}>
            {props.emailError}
          </p>
        )}
        {!typingEmail && (
          <p className="hp-help">
            <button type="button" className="hp-link-button press" disabled={pending} onClick={props.onOtherWay}>
              {t('hosted.auth.changeEmail')}
            </button>
          </p>
        )}
      </div>

      {typingEmail && validEmail && (
        <div className="hp-signin-methods" role="group" aria-label={t('hosted.auth.title')}>
          <button type="button" className="btn btn-primary btn-md hp-block" disabled={pending} onClick={props.onCode}>
            <span>{t('hosted.auth.method.code')}</span>
          </button>
          <button type="button" className="btn btn-secondary btn-md hp-block" disabled={pending} aria-busy={props.passkeyPending} onClick={props.onPasskey}>
            {props.passkeyPending ? <span className="btn-spinner hp-inline-spinner" aria-hidden="true" /> : <PasskeyIcon />}
            <span>{t('hosted.auth.method.passkey')}</span>
          </button>
          <button type="button" className="btn btn-secondary btn-md hp-block" disabled={pending} onClick={props.onPasswordMethod}>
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
                ref={props.passwordRef}
                id={`${ids}-password`}
                className={`input hp-ltr-input ${props.passwordError ? 'input-error' : ''}`}
                type={props.showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                dir="ltr"
                autoFocus
                readOnly={pending}
                value={props.password}
                aria-invalid={Boolean(props.passwordError)}
                aria-describedby={props.passwordError ? `${ids}-password-error` : undefined}
                onChange={(e) => props.onPassword(e.target.value)}
              />
              <button type="button" className="hp-password-toggle press" aria-pressed={props.showPassword} aria-controls={`${ids}-password`} onClick={() => props.onShowPassword(!props.showPassword)}>
                {t(props.showPassword ? 'hosted.auth.hide' : 'hosted.auth.show')}
              </button>
            </div>
            {props.passwordError && (
              <p className="hp-field-error" id={`${ids}-password-error`}>
                {props.passwordError}
              </p>
            )}
          </div>
          <button type="submit" className="btn btn-primary btn-md hp-block" disabled={pending} aria-busy={props.passwordPending}>
            {props.passwordPending && <span className="btn-spinner hp-inline-spinner" aria-hidden="true" />}
            <span>{t(props.passwordPending ? 'hosted.auth.submitting' : 'hosted.auth.submit')}</span>
          </button>
          <p className="hp-help">
            {props.recoveryDoor && <Link to="/recover">{t('hosted.auth.forgot')}</Link>}
            {props.recoveryDoor && <span aria-hidden="true"> · </span>}
            <button type="button" className="hp-link-button press" disabled={pending} onClick={props.onOtherWay}>
              {t('hosted.auth.otherWay')}
            </button>
          </p>
        </>
      )}
    </form>
  );
}
