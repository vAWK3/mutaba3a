import { useId, useState, type FormEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { ApiError } from '../api/client';
import { isValidPhone } from '../format/phone';

/**
 * MUT-762: one phone field, saved or cleared. Used by You › Phone (the person's own number) and by the desk's contact
 * drawer (the accountant's note for a client). A bad number is an inline error before and after the server's 422; any
 * other failure says so once. `onSave` gets the trimmed number, or null to clear it.
 */
export function PhoneForm({ initial, onSave, formId, hideSubmit = false }: { initial: string | null; onSave: (phone: string | null) => Promise<void>; formId?: string; hideSubmit?: boolean }) {
  const t = useT();
  const ids = useId();
  const [value, setValue] = useState(initial ?? '');
  const [error, setError] = useState<'invalid' | 'failed' | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(next: string | null) {
    setBusy(true);
    setError(null);
    try {
      await onSave(next);
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'VALIDATION_FAILED' ? 'invalid' : 'failed');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const trimmed = value.trim();
    if (trimmed === '') return void (initial ? save(null) : undefined);
    if (!isValidPhone(trimmed)) return setError('invalid');
    void save(trimmed);
  }

  return (
    <form id={formId ?? `${ids}-form`} noValidate onSubmit={submit}>
      <div className="hp-field">
        <label htmlFor={`${ids}-phone`}>{t('hosted.phone.label')}</label>
        <input
          id={`${ids}-phone`}
          className={`input ${error === 'invalid' ? 'input-error' : ''}`}
          type="tel"
          name="phone"
          dir="ltr"
          autoComplete="tel"
          value={value}
          aria-invalid={error === 'invalid'}
          aria-describedby={error ? `${ids}-error` : undefined}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
        />
        {error && (
          <p className="hp-field-error" id={`${ids}-error`} role="alert">
            {t(error === 'invalid' ? 'hosted.phone.invalid' : 'hosted.phone.failed')}
          </p>
        )}
      </div>
      {!hideSubmit && (
        <div className="hp-desk-next">
          <Button type="submit" isLoading={busy}>
            {t('hosted.phone.save')}
          </Button>
          {initial && (
            <Button type="button" variant="ghost" onClick={() => void save(null)} disabled={busy}>
              {t('hosted.phone.clear')}
            </Button>
          )}
        </div>
      )}
    </form>
  );
}
