import { useId, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { api, ApiError } from '../api/client';
import { passkeysToReview } from '../passkeys/review';
import { useMe } from '../session/me';
import { NEW_PASSWORD_POLICY, isCommonPasswordRefusal, passwordProblem, type PasswordProblem } from '../pages/auth/setupLink';
import { ErrorIcon } from '../../components/icons/generated';
import { Drawer } from './Drawer';
import { useToast } from './Toast';

/**
 * Change your own password (MUT-237), from the account menu. Reuses the
 * setup page's password rule and field shape (`setupLink.ts`): a visible
 * hint, a show/hide toggle on each field, inline refusal before anything is
 * sent, no confirm field — mistyping a password that's never shown is the one
 * failure mode a toggle exists to prevent. A wrong current password is a
 * banner, not a field error — it isn't this field that's invalid, the
 * account doesn't recognise it.
 *
 * MUT-415: a person with passkeys goes on to the passkey review in this
 * drawer's place, since passkeys survive the change; without any, it closes.
 *
 * MUT-596: an account Sign in with Malafat created has no password of its own
 * (`ownPassword` false): there is no current one to ask for, so this sets the
 * first one, under its own title.
 */

const POLICY_VARS = { min: NEW_PASSWORD_POLICY.minLength, max: NEW_PASSWORD_POLICY.maxLength };
const FORM_ID = 'hosted-change-password-form';

type FieldError = PasswordProblem | 'common';
type Banner = { kind: 'wrongCurrent' } | { kind: 'unreachable' } | { kind: 'signInAgain' };

export function ChangePasswordDrawer({ onClose, onReviewPasskeys }: { onClose: () => void; onReviewPasskeys?: () => void }) {
  const t = useT();
  const showToast = useToast();
  const currentRef = useRef<HTMLInputElement>(null);
  const ids = useId();
  const queryClient = useQueryClient();
  // `=== false`: an API older than 1.113.0 sends no ownPassword; every account there has its own.
  const firstPassword = useMe().user.ownPassword === false;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [fieldError, setFieldError] = useState<FieldError | null>(null);
  const [banner, setBanner] = useState<Banner | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const problem = passwordProblem(newPassword);
    if (problem) {
      setFieldError(problem);
      return;
    }
    setFieldError(null);
    setBanner(null);
    setPending(true);
    try {
      await api.changePassword(firstPassword ? { newPassword } : { currentPassword, newPassword });
      // MUT-262: whatever failed on the old cookie while the change was in flight is read again under the new one.
      void queryClient.invalidateQueries();
      const review = onReviewPasskeys ? await passkeysToReview(queryClient) : false;
      showToast(t('hosted.account.changePassword.success'), { tone: 'info' });
      if (review) onReviewPasskeys?.();
      else onClose();
    } catch (error) {
      // MUT-596: a first password needs a recent sign-in (the passkey rule); this session's is too old.
      if (firstPassword && error instanceof ApiError && error.code === 'RECENT_SIGN_IN_REQUIRED') {
        setBanner({ kind: 'signInAgain' });
        return;
      }
      // A first password set meanwhile in another tab: there is no current field here to blame, so it reads as "try again".
      if (error instanceof ApiError && error.code === 'CURRENT_PASSWORD_WRONG' && !firstPassword) {
        setBanner({ kind: 'wrongCurrent' });
        currentRef.current?.focus();
      } else if (error instanceof ApiError && error.status === 422) {
        setFieldError(isCommonPasswordRefusal(error) ? 'common' : 'tooShort');
      } else {
        setBanner({ kind: 'unreachable' });
      }
    } finally {
      setPending(false);
    }
  }

  const bannerId = `${ids}-banner`;
  const ruleId = `${ids}-rule`;
  const errorId = `${ids}-error`;

  return (
    <Drawer
      title={t(firstPassword ? 'hosted.secondWayIn.setPassword' : 'hosted.account.changePassword.title')}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <div className="drawer-footer-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} aria-disabled={pending || undefined}>
            {pending ? t('hosted.account.changePassword.saving') : t('hosted.account.changePassword.submit')}
          </Button>
        </div>
      }
    >
      <form id={FORM_ID} noValidate onSubmit={onSubmit}>
        {banner && (
          <div className="hp-banner hp-banner-error" role="alert" id={bannerId}>
            <ErrorIcon className="hp-banner-icon" />
            <span>{t(banner.kind === 'wrongCurrent' ? 'hosted.account.changePassword.wrongCurrent' : banner.kind === 'signInAgain' ? 'hosted.secondWayIn.signInAgainPassword' : 'hosted.auth.unreachable')}</span>
          </div>
        )}

        {!firstPassword && (
          <div className="form-group">
            <label className="form-label" htmlFor={`${ids}-current`}>
              {t('hosted.account.changePassword.current')}
            </label>
            <div className="hp-password">
              <input
                ref={currentRef}
                id={`${ids}-current`}
                className="input"
                type={showCurrent ? 'text' : 'password'}
                autoComplete="current-password"
                dir="ltr"
                autoFocus
                readOnly={pending}
                value={currentPassword}
                aria-describedby={banner ? bannerId : undefined}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <button type="button" className="hp-password-toggle press" aria-pressed={showCurrent} aria-controls={`${ids}-current`} onClick={() => setShowCurrent((shown) => !shown)}>
                {t(showCurrent ? 'hosted.auth.hide' : 'hosted.auth.show')}
              </button>
            </div>
          </div>
        )}

        <div className="form-group">
          <label className="form-label" htmlFor={`${ids}-new`}>
            {t('hosted.account.changePassword.new')}
          </label>
          <div className="hp-password">
            <input
              id={`${ids}-new`}
              className={`input ${fieldError ? 'input-error' : ''}`}
              autoFocus={firstPassword}
              type={showNew ? 'text' : 'password'}
              autoComplete="new-password"
              dir="ltr"
              readOnly={pending}
              value={newPassword}
              aria-invalid={Boolean(fieldError)}
              aria-describedby={[ruleId, fieldError ? errorId : null].filter(Boolean).join(' ')}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <button type="button" className="hp-password-toggle press" aria-pressed={showNew} aria-controls={`${ids}-new`} onClick={() => setShowNew((shown) => !shown)}>
              {t(showNew ? 'hosted.auth.hide' : 'hosted.auth.show')}
            </button>
          </div>
          <p className="form-hint" id={ruleId}>
            {t('hosted.setup.rule', POLICY_VARS)}
          </p>
          {fieldError && (
            <p className="form-error" id={errorId}>
              {t(`hosted.setup.${fieldError}`, POLICY_VARS)}
            </p>
          )}
        </div>
      </form>
    </Drawer>
  );
}
