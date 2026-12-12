import { useRef, useState, type DragEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { isolate } from '../../../lib/utils';
import { useToast } from '../Toast';
import { CHEQUE_PHOTO_TYPES, checkChequePhoto } from './chequeForm';
import './cheques.css';

export interface ChequeDropZoneProps {
  /** The photos that passed the file rules: one cheque each. */
  onFiles: (files: File[]) => void;
  /** How many photos are being read now: the zone turns into "Reading n cheques" in place. */
  reading: number;
  disabled?: boolean;
  /** The profile's receipts address ("Or forward to …"); absent where the email door is off or the payment is being recorded now. */
  forwardTo?: string | null;
  /** The quiet last way in: typing the cheque. */
  onTypeIt: () => void;
}

/**
 * MUT-1415 (ux.md §13.1): the cheque's first way in on the portal, a drop zone for the photos (several at once), then
 * one line "Or forward to …", then "Type it" as a quiet text link, never a button beside Upload. Shared with MUT-1424.
 */
export function ChequeDropZone({ onFiles, reading, disabled = false, forwardTo, onTypeIt }: ChequeDropZoneProps) {
  const { t } = useLanguage();
  const tp = useTp();
  const showToast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const busy = reading > 0;

  const take = (picked: File[]) => {
    if (disabled || picked.length === 0) return;
    const problem = picked.map((file) => checkChequePhoto(file)).find((p) => p !== null);
    const good = picked.filter((file) => checkChequePhoto(file) === null);
    if (problem) showToast(t(`hosted.cheques.errors.${problem}`));
    if (good.length > 0) onFiles(good);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    take(Array.from(event.dataTransfer.files));
  };

  return (
    <div className="hp-cheque-block-door">
      <div
        className="hp-cheque-drop"
        data-testid="cheque-drop"
        data-over={over || undefined}
        data-busy={busy || undefined}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        {busy ? (
          <strong role="status">{tp('hosted.cheques.reading', reading)}</strong>
        ) : (
          <>
            <strong>{t('hosted.cheques.drop')}</strong>
            <Button type="button" variant="primary" size="sm" disabled={disabled} onClick={() => input.current?.click()} data-testid="cheque-upload">
              {t('hosted.cheques.upload')}
            </Button>
            {forwardTo && <p className="hp-cheque-drop-line">{t('hosted.cheques.forward', { address: isolate(forwardTo) })}</p>}
          </>
        )}
        <input
          ref={input}
          type="file"
          multiple
          accept={CHEQUE_PHOTO_TYPES.join(',')}
          hidden
          aria-label={t('hosted.cheques.input')}
          data-testid="cheque-input"
          onChange={(event) => {
            const picked = Array.from(event.target.files ?? []);
            event.target.value = '';
            take(picked);
          }}
        />
      </div>
      <button type="button" className="hp-cheque-link" onClick={onTypeIt} data-testid="cheque-type-it">
        {t('hosted.cheques.typeIt')}
      </button>
    </div>
  );
}
