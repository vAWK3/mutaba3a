import { useEffect, useRef, useState, type RefObject } from 'react';
import { Button } from '../../../components/ui/Button';
import { Input } from '../../../components/ui/Input';
import { useLanguage } from '../../../lib/i18n/core';
import { formatDay } from '../../format/dates';
import { rateDistance, shownRate, validRate } from '../../data/issuingRules';

/**
 * MUT-1868 (ux F4, AD1-AD10): the person's own rate for one document, from the rate row's Change. A popover anchored to
 * the row (`hp-popover hp-grow-from-end`; reduced motion is in the existing CSS). The field is LTR with a decimal
 * keypad, up to 4 decimals; every valid keystroke goes up (`onDraft`) so the shekel figures follow it live. Under it,
 * the official rate as the reference, in the attention colour when the person's rate is more than 10% away (never
 * blocking). Done keeps it (disabled while invalid); Use the official rate is the way back, with no confirm. Escape, an
 * outside press or leaving without Done is a cancel.
 */
export interface RateReference {
  rate: string;
  rateDate: string;
}

export interface RateOverridePopoverProps {
  /** The rate in force when it opened: the person's own, else empty. */
  initial: string;
  reference: RateReference | null;
  /** A valid value while typing; null when the field holds no valid rate. */
  onDraft: (value: string | null) => void;
  /** Done: the rate to keep (the official one when it equals the reference: `null`). */
  onDone: (value: string | null) => void;
  onUseOfficial: () => void;
  onCancel: () => void;
  anchorRef: RefObject<HTMLElement | null>;
}

export function RateOverridePopover({ initial, reference, onDraft, onDone, onUseOfficial, onCancel, anchorRef }: RateOverridePopoverProps) {
  const { t, language } = useLanguage();
  const [value, setValue] = useState(initial !== '' ? initial : reference ? shownRate(reference.rate) : '');
  const panelRef = useRef<HTMLDivElement>(null);
  const finished = useRef(false);
  const mounted = useRef(false);
  const left = useRef(false);
  const cancel = useRef(onCancel);
  useEffect(() => {
    cancel.current = onCancel;
  });
  const valid = validRate(value);
  const far = valid && reference ? rateDistance(value.trim(), reference.rate).far : false;

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !anchorRef.current?.contains(target)) cancel.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        cancel.current();
        anchorRef.current?.focus();
      }
    };
    mounted.current = true;
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
      // Leaving without Done or the way back keeps the rate that was in force. StrictMode's test unmount mounts again at once: that is no leaving.
      mounted.current = false;
      queueMicrotask(() => {
        if (mounted.current || finished.current || left.current) return;
        left.current = true;
        cancel.current();
      });
    };
  }, [anchorRef]);

  const change = (next: string) => {
    setValue(next);
    onDraft(validRate(next) ? next.trim() : null);
  };
  const done = () => {
    if (!valid) return;
    finished.current = true;
    onDone(reference && rateDistance(value.trim(), reference.rate).direction === 'none' ? null : value.trim());
  };
  const useOfficial = () => {
    finished.current = true;
    onUseOfficial();
  };

  return (
    <div ref={panelRef} className="hp-popover hp-grow-from-end hp-rate-popover" role="dialog" aria-label={t('hosted.issue.fx.change')} data-testid="rate-popover">
      <Input
        label={t('hosted.issue.fx.rateField')}
        id="issue-fx-rate"
        value={value}
        dir="ltr"
        inputMode="decimal"
        autoComplete="off"
        autoFocus
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            done();
          }
        }}
        error={!valid ? t('hosted.issue.fx.rateInvalid') : undefined}
      />
      {reference && (
        <p className="hp-rate-reference" data-far={far ? 'true' : undefined} data-testid="rate-reference">
          {t('hosted.issue.fx.refOfficial', { rate: shownRate(reference.rate), date: formatDay(reference.rateDate, language) })}
        </p>
      )}
      <div className="hp-rate-actions">
        <Button type="button" size="sm" disabled={!valid} onClick={done} data-testid="rate-done">
          {t('hosted.issue.fx.done')}
        </Button>
        {reference && (
          <button type="button" className="hp-link-button press" onClick={useOfficial} data-testid="rate-use-official">
            {t('hosted.issue.fx.backOfficial')}
          </button>
        )}
      </div>
    </div>
  );
}
