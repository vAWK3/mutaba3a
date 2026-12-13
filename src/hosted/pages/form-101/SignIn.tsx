import { useEffect, useRef, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { VisibilityIcon, VisibilityOffIcon, LockIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { PinBoxes } from '../../components/PinBoxes';
import { form101Api, problemOf, type Form101Hello, type Form101Problem } from './form101Api';
import { clock } from './form101Format';

type Phase = 'start' | 'code' | 'password';

export const FORM_101_PASSWORD_MIN = 8;
const CODE_LENGTH = 6;

/**
 * MUT-1904 (ux.md §4 E1, Basel's accepted refinement 1): first visit is link, then the code, then the password is set
 * (the phone is proved before a password binds to the employee); a return visit is two short screens, password then
 * code, each with one input and its own keyboard. The code is sent only on the press of "Send code", so a link preview
 * or an accidental open costs no SMS and the person sees where the code goes first. Three wrong codes or five wrong
 * passwords lock the door until a clock time (24-hour, no countdown).
 */
export function SignIn({ token, hello, onSignedIn, onDead }: { token: string; hello: Form101Hello; onSignedIn: (session: string) => void; onDead: () => void }) {
  const { t, language } = useLanguage();
  const [phase, setPhase] = useState<Phase>('start');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [shown, setShown] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Form101Problem | null>(null);
  const [lockedUntil, setLockedUntil] = useState<string | null>(hello.lockedUntil);
  const [sentTo, setSentTo] = useState(hello.contactMasked);
  const [resendAt, setResendAt] = useState<Date | null>(null);
  const [canResend, setCanResend] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [session, setSession] = useState<string | null>(null);
  const [weak, setWeak] = useState(false);
  const submitted = useRef('');

  useEffect(() => {
    if (!resendAt) return undefined;
    const wait = Math.max(0, resendAt.getTime() - Date.now());
    const timer = setTimeout(() => setCanResend(true), wait);
    return () => clearTimeout(timer);
  }, [resendAt]);

  const locked = lockedUntil !== null && new Date(lockedUntil).getTime() > Date.now();

  function fail(failure: unknown) {
    const { problem: p, lockedUntil: until } = problemOf(failure);
    if (p === 'dead') return onDead();
    if (until) setLockedUntil(until);
    setProblem(p);
  }

  async function sendCode() {
    setBusy(true);
    setProblem(null);
    try {
      const answer = await form101Api.sendCode({ token, locale: language, ...(hello.step === 'PASSWORD' ? { password } : {}) });
      setSentTo(answer.data.sentTo);
      setResendAt(new Date(Date.now() + answer.data.resendAfterSeconds * 1000));
      setCanResend(false);
      setCode('');
      submitted.current = '';
      setPhase('code');
    } catch (failure) {
      fail(failure);
    } finally {
      setBusy(false);
    }
  }

  async function submitCode(digits: string) {
    if (busy || submitted.current === digits) return;
    submitted.current = digits;
    setBusy(true);
    setProblem(null);
    try {
      const answer = await form101Api.signIn({ token, code: digits });
      if (answer.data.stage === 'SETUP') {
        setSession(answer.data.session);
        setPhase('password');
      } else {
        onSignedIn(answer.data.session);
      }
    } catch (failure) {
      setCode('');
      submitted.current = '';
      fail(failure);
    } finally {
      setBusy(false);
    }
  }

  async function setPasscode() {
    setProblem(null);
    setWeak(false);
    if (password.length < FORM_101_PASSWORD_MIN || password !== confirm || !session) {
      setProblem('failed');
      return;
    }
    setBusy(true);
    try {
      const answer = await form101Api.setPasscode(session, password);
      onSignedIn(answer.data.session);
    } catch (failure) {
      const { problem: p } = problemOf(failure);
      if (p === 'failed') setWeak(true);
      else fail(failure);
    } finally {
      setBusy(false);
    }
  }

  const heading = (
    <header className="f101-hello">
      <p className="f101-employer" dir="auto">{hello.employerName}</p>
      <h1>{t('hosted.form101.title', { year: hello.taxYear })}</h1>
    </header>
  );
  const lockLine = locked && lockedUntil ? <p className="hp-field-error" role="alert"><LockIcon size={14} /> {t('hosted.form101.lockedUntil', { time: clock(lockedUntil, language) })}</p> : null;
  const issue = problem && problem !== 'locked' ? t(`hosted.form101.problem.${problem}`) : null;

  if (phase === 'code') {
    return (
      <section className="f101-signin" aria-live="polite">
        {heading}
        <p className="f101-sent-to">{t('hosted.form101.codeSentTo', { masked: sentTo ?? '' })}</p>
        <div dir="ltr" className="f101-pin">
          <PinBoxes
            value={code}
            length={CODE_LENGTH}
            label={t('hosted.form101.codeLabel')}
            boxLabel={(n, total) => `${t('hosted.form101.codeLabel')}, ${n} / ${total}`}
            invalid={problem === 'wrongCode'}
            disabled={busy || locked}
            autoFocus
            onChange={(digits) => {
              setCode(digits);
              if (digits.length === CODE_LENGTH) void submitCode(digits);
            }}
          />
        </div>
        {lockLine}
        {issue && <p className="hp-field-error" role="alert">{issue}</p>}
        {resendAt && (
          <Button variant="ghost" disabled={!canResend || busy || locked} onClick={() => void sendCode()}>
            {canResend ? t('hosted.form101.resend') : t('hosted.form101.resendAt', { time: clock(resendAt.toISOString(), language) })}
          </Button>
        )}
      </section>
    );
  }

  if (phase === 'password') {
    return (
      <section className="f101-signin">
        {heading}
        <div className="f101-password">
          <Input id="f101-new-password" type={shown ? 'text' : 'password'} label={t('hosted.form101.password')} hint={t('hosted.form101.passwordMin')} autoComplete="new-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} />
          <Input id="f101-confirm-password" type={shown ? 'text' : 'password'} label={t('hosted.form101.passwordConfirm')} autoComplete="new-password" dir="ltr" value={confirm} error={confirm && confirm !== password ? t('hosted.form101.mismatch') : undefined} onChange={(e) => setConfirm(e.target.value)} />
          <button type="button" className="f101-toggle" aria-pressed={shown} aria-label={t('hosted.form101.showHide')} onClick={() => setShown((on) => !on)}>
            {shown ? <VisibilityOffIcon size={20} /> : <VisibilityIcon size={20} />}
          </button>
        </div>
        {weak && <p className="hp-field-error" role="alert">{t('hosted.form101.passwordWeak')}</p>}
        {issue && <p className="hp-field-error" role="alert">{issue}</p>}
        <Button variant="primary" size="lg" isLoading={busy} keepLabelWhileLoading disabled={password.length < FORM_101_PASSWORD_MIN || password !== confirm} onClick={() => void setPasscode()}>
          {t('hosted.form101.continue')}
        </Button>
      </section>
    );
  }

  const returning = hello.step === 'PASSWORD';
  return (
    <section className="f101-signin">
      {heading}
      <p className="f101-hello-name" dir="auto">{t('hosted.form101.hello', { firstName: hello.firstName })}</p>
      {returning ? (
        <>
          <Input id="f101-password" type="password" label={t('hosted.form101.password')} autoComplete="current-password" dir="ltr" value={password} error={problem === 'wrongPassword' ? t('hosted.form101.wrongPassword') : undefined} onChange={(e) => setPassword(e.target.value)} />
          <button type="button" className="hp-link-button" onClick={() => setForgot(true)}>{t('hosted.form101.forgot')}</button>
          {forgot && <p className="f101-forgot" role="status">{t('hosted.form101.forgotAnswer')}</p>}
        </>
      ) : (
        <p className="f101-sent-to">{t('hosted.form101.codeGoesTo', { masked: hello.contactMasked })}</p>
      )}
      {lockLine}
      {issue && problem !== 'wrongPassword' && (
        <p className="hp-field-error" role="alert">
          {issue}
          {(problem === 'offline' || problem === 'failed') && <>{' '}<button type="button" className="hp-link-button" onClick={() => void sendCode()}>{t('hosted.form101.retry')}</button></>}
        </p>
      )}
      <Button variant="primary" size="lg" isLoading={busy} keepLabelWhileLoading disabled={locked || (returning && !password)} onClick={() => void sendCode()}>
        {t(returning ? 'hosted.form101.signIn' : 'hosted.form101.sendCode')}
      </Button>
    </section>
  );
}
