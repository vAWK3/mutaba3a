import { useEffect, useState } from 'react';
import { api, ApiError, apiErrorReason } from '../../api/client';

/** MUT-2690: the emailed code, asked once per person and office. Sent only when the person presses. */
const RESEND_AFTER = 60;
export type CodeError = { kind: 'wrong'; triesLeft: number } | { kind: 'dead' } | { kind: 'expired' } | { kind: 'mail' } | null;

export function useCodeStep(profileId: string, requestId: string, onConfirmed: () => void) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<CodeError>(null);
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [noEmail, setNoEmail] = useState(false);

  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds((left) => left - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  const send = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const answer = await api.askOwnConfirmationCode(profileId, requestId);
      if (answer.confirmed) return onConfirmed();
      setSent(true);
      setCode('');
      setSeconds(RESEND_AFTER);
    } catch (failure) {
      if (failure instanceof ApiError && apiErrorReason(failure) === 'CANNOT_CONFIRM') setNoEmail(true);
      else if (failure instanceof ApiError && failure.status === 429) {
        setSent(true);
        setSeconds(failure.retryAfterSeconds ?? RESEND_AFTER);
      } else setError({ kind: 'mail' });
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (busy || !/^\d{6}$/.test(code)) return;
    setBusy(true);
    try {
      await api.confirmOwnCode(profileId, requestId, code);
      onConfirmed();
    } catch (failure) {
      const reason = failure instanceof ApiError ? apiErrorReason(failure) : undefined;
      const left = failure instanceof ApiError ? (failure.details as { triesLeft?: number } | null)?.triesLeft : undefined;
      setCode('');
      if (reason === 'CODE_WRONG') setError(left ? { kind: 'wrong', triesLeft: left } : { kind: 'dead' });
      else if (reason === 'CODE_EXPIRED') setError({ kind: 'expired' });
      else setError({ kind: 'mail' });
    } finally {
      setBusy(false);
    }
  };

  const over = error?.kind === 'dead' || error?.kind === 'expired';
  return { sent, code, setCode, error, seconds, busy, noEmail, over, send, confirm };
}
export type CodeStep = ReturnType<typeof useCodeStep>;
