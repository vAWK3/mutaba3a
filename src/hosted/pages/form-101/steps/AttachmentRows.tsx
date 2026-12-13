import { useRef } from 'react';
import { Button } from '../../../../components/ui/Button';
import { AttachIcon, PendingIcon, SuccessIcon } from '../../../../components/icons/generated';
import type { Language } from '../../../../lib/i18n/types';
import { attachmentLabel } from '../form101Labels';

/**
 * MUT-1904 (ux.md §4 E2): one row per required document: its name, its state, "Take a photo" and "Choose a file" as on
 * the employee's upload link (`/u`), and "Unchanged" / "Replace" when an earlier file may stand in. Continue is blocked
 * while a required file is missing (the step says which). Files go to the signed URL straight, never through the page.
 */
type T = (key: string, vars?: Record<string, string | number>) => string;

export type SlotState = 'uploading' | 'checking' | 'type' | 'size' | 'failed' | undefined;

export interface Slot {
  kind: string;
  row: number | null;
  key: string;
}

export function AttachmentRows({ slots, attached, reusable, states, missing, language, t, onPick, onReuse }: {
  slots: readonly Slot[];
  /** Keys (`KIND` or `KIND:<row>`) on the draft. */
  attached: ReadonlySet<string>;
  /** Kinds an earlier accepted form lets stand in. */
  reusable: ReadonlySet<string>;
  states: Readonly<Record<string, SlotState>>;
  /** Slot keys the step found missing after a press of Continue. */
  missing: ReadonlySet<string>;
  language: Language;
  t: T;
  onPick: (slot: Slot, file: File | undefined) => void;
  onReuse: (kind: string) => void;
}) {
  if (slots.length === 0) return null;
  return (
    <ul className="f101-attachments" aria-label={t('hosted.form101.documents')}>
      {slots.map((slot) => (
        <Row key={slot.key} slot={slot} attached={attached.has(slot.key)} canReuse={reusable.has(slot.kind) && !attached.has(slot.key)} state={states[slot.key]} isMissing={missing.has(slot.key)} language={language} t={t} onPick={onPick} onReuse={onReuse} />
      ))}
    </ul>
  );
}

function Row({ slot, attached, canReuse, state, isMissing, language, t, onPick, onReuse }: {
  slot: Slot;
  attached: boolean;
  canReuse: boolean;
  state: SlotState;
  isMissing: boolean;
  language: Language;
  t: T;
  onPick: Parameters<typeof AttachmentRows>[0]['onPick'];
  onReuse: (kind: string) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const busy = state === 'uploading' || state === 'checking';
  const name = attachmentLabel(slot.kind, language) + (slot.row === null ? '' : ` ${slot.row + 1}`);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    onPick(slot, e.target.files?.[0]);
    e.target.value = '';
  };
  return (
    <li className="f101-attachment" data-attachment={slot.key} data-state={attached ? 'done' : state ?? (isMissing ? 'missing' : 'empty')}>
      <div className="f101-attachment-head">
        {attached ? <SuccessIcon size={16} /> : busy ? <PendingIcon size={16} /> : <AttachIcon size={16} />}
        <span className="f101-attachment-name" dir="auto">{name}</span>
      </div>
      {state === 'checking' && <p className="f101-attachment-note">{t('hosted.form101.scanning')}</p>}
      {state === 'uploading' && <p className="f101-attachment-note">{t('hosted.form101.uploading')}</p>}
      {(state === 'type' || state === 'size' || state === 'failed') && <p className="hp-field-error" role="alert">{t(`hosted.form101.fileProblem.${state}`)}</p>}
      {isMissing && !attached && !state && <p className="hp-field-error" role="alert">{t('hosted.form101.required')}</p>}
      <div className="f101-attachment-actions">
        <input ref={camera} type="file" hidden accept="image/*" capture="environment" aria-label={t('hosted.form101.takePhoto')} onChange={pick} />
        <input ref={files} type="file" hidden accept=".pdf,.jpg,.jpeg,.png,.heic,application/pdf,image/jpeg,image/png,image/heic" aria-label={t('hosted.form101.chooseFile')} onChange={pick} />
        {canReuse && <Button variant="primary" onClick={() => onReuse(slot.kind)}>{t('hosted.form101.unchanged')}</Button>}
        <Button variant={canReuse ? 'ghost' : 'secondary'} disabled={busy} onClick={() => camera.current?.click()}>{t(attached ? 'hosted.form101.replace' : 'hosted.form101.takePhoto')}</Button>
        <Button variant="ghost" disabled={busy} onClick={() => files.current?.click()}>{t('hosted.form101.chooseFile')}</Button>
      </div>
    </li>
  );
}
