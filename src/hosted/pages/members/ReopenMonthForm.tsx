import { useState, type FormEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';

/** MUT-312: the reason a month is reopened, on Firm › Month close and on the month's own page (MUT-2817). */
export function ReopenMonthForm({ month, reason, onReason, onSubmit, onCancel, busy }: { month: string; reason: string; onReason: (next: string) => void; onSubmit: (event: FormEvent, reason: string) => void; onCancel: () => void; busy: boolean }) {
  const { t } = useLanguage();
  const [missing, setMissing] = useState(false);
  const submit = (event: FormEvent) => {
    if (reason.trim() === '') {
      event.preventDefault();
      setMissing(true);
      return;
    }
    onSubmit(event, reason.trim());
  };
  return (
    <form className="hp-passkey-confirm" onSubmit={submit} noValidate>
      <Input
        label={t('hosted.close.reason')}
        value={reason}
        maxLength={500}
        autoFocus
        required
        error={missing ? t('hosted.approval.reasonRequired') : undefined}
        onChange={(event) => {
          onReason(event.target.value);
          setMissing(false);
        }}
      />
      <div className="hp-passkey-actions">
        <Button type="submit" size="sm" disabled={busy}>
          {t('hosted.close.reopenMonth', { month })}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
