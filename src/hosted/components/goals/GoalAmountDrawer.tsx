import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import type { Currency } from '../../api/client';
import { Drawer } from '../Drawer';
import { minorToDecimal } from '../../format/currencies';
import { typedMinor } from '../../data/goalRules';

export interface GoalAmountDrawerProps {
  title: string;
  goalName?: string;
  currency: Currency;
  minor?: number | null;
  /** The most it can be: taking money out. */
  most?: { minor: number; text: string };
  zero?: boolean;
  busy: boolean;
  onSave: (minor: number) => Promise<unknown>;
  onClose: () => void;
  /** Skip this month, beside Save. */
  extra?: ReactNode;
  children?: ReactNode;
}

/** One amount for a goal: another amount for the month, money added or taken out, what is really still there. */
export function GoalAmountDrawer({ title, goalName, currency, minor = null, most, zero = false, busy, onSave, onClose, extra, children }: GoalAmountDrawerProps) {
  const t = useT();
  const id = useId();
  const [text, setText] = useState(minor === null ? '' : minorToDecimal(minor, currency).replace(/\.0+$/, ''));
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const typed = typedMinor(text, currency, zero);
    if (typed === null) return setError(t('hosted.conversions.errors.amountInvalid'));
    if (most && typed > most.minor) return setError(most.text);
    if (await onSave(typed)) onClose();
  };
  return (
    <Drawer
      title={title}
      onClose={onClose}
      closeLabel={t('common.close')}
      footer={
        <>
          <div className="drawer-footer-left">{extra}</div>
          <div className="drawer-footer-right">
            <Button type="button" variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form={id} disabled={busy}>
              {busy ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </>
      }
    >
      <form id={id} onSubmit={(event) => void submit(event)} noValidate>
        {goalName !== undefined && (
          <p className="hp-goal-for">
            <bdi dir="auto">{goalName}</bdi>
          </p>
        )}
        {children}
        <div className="form-group">
          <label className="form-label" htmlFor={`${id}-amount`}>
            {t('hosted.goals.amount')} <bdi>{currency}</bdi>
          </label>
          <input id={`${id}-amount`} className="input" type="text" inputMode="decimal" dir="ltr" autoComplete="off" value={text} aria-invalid={error !== null || undefined} aria-describedby={error ? `${id}-error` : most ? `${id}-most` : undefined} onChange={(e) => { setText(e.target.value); setError(null); }} />
          {error ? (
            <p className="form-error" id={`${id}-error`} role="alert">
              {error}
            </p>
          ) : (
            most && (
              <p className="form-hint" id={`${id}-most`}>
                {most.text}
              </p>
            )
          )}
        </div>
      </form>
    </Drawer>
  );
}
