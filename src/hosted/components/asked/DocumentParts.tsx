import { useId, useRef, useState, type DragEvent } from 'react';
import { Button } from '../../../components/ui/Button';
import { useT } from '../../../lib/i18n/core';
import { docState, FILE_ACCEPT, type DocState, type OwnDocument } from '../../data/askedRules';
import type { Held, Note } from './useAskedAnswers';

export function useDocTitle() {
  const t = useT();
  return (doc: OwnDocument) => doc.name ?? t(`hosted.docRequests.type.${doc.documentType}`);
}

const TONE: Record<DocState | 'toConfirm' | 'sending' | 'notSent', 'warn' | 'ok' | 'plain'> = {
  asked: 'warn', sentBack: 'warn', toConfirm: 'warn', notSent: 'warn', toSign: 'warn', cantSign: 'plain', sending: 'plain', checking: 'plain', sealing: 'plain', received: 'ok', signed: 'ok',
};

export function DocTag({ doc, held }: { doc: OwnDocument; held: Held | undefined }) {
  const t = useT();
  const state = held ? ({ confirm: 'toConfirm', sending: 'sending', failed: 'notSent' } as const)[held.state] : docState(doc);
  const label = state === 'asked' ? 'requested' : state;
  return <span className={`hp-asked-tag hp-asked-tag--${TONE[state]}`}>{t(`hosted.asked.${label}`)}</span>;
}

const NOTE_KEY: Record<Note, string> = {
  tooMany: 'hosted.asked.tooMany',
  wrongKind: 'hosted.asked.kinds',
  tooBig: 'hosted.asked.tooBig',
  unreadable: 'hosted.docRequests.doc.refused',
  refused: 'hosted.docRequests.doc.refused',
  already: 'hosted.asked.already',
  makhzan: 'hosted.docRequests.problem.unavailable',
};

/** Why the office sent it back, or why the last files were not taken. */
export function DocNotes({ doc, note }: { doc: OwnDocument; note: Note | undefined }) {
  const t = useT();
  return (
    <>
      {doc.status === 'REJECTED' && !doc.checking && doc.rejectReason && (
        <p className="hp-asked-reason">
          <bdi>{doc.rejectReason}</bdi>
        </p>
      )}
      {doc.problem && <p className="hp-asked-reason">{t('hosted.asked.unsafe')}</p>}
      {note && (
        <p className="hp-asked-error" role="alert">
          {t(NOTE_KEY[note])}
        </p>
      )}
    </>
  );
}

interface ChooseProps {
  doc: OwnDocument;
  held: Held | undefined;
  disabled: boolean;
  wide: boolean;
  onFiles: (files: File[]) => void;
  onRetry: () => void;
  onConfirm: () => void;
  onRemove: () => void;
}

/** A document still to send: choose or drop; held for the code, or not sent, with its files kept. */
export function ChooseFile({ doc, held, disabled, wide, onFiles, onRetry, onConfirm, onRemove }: ChooseProps) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const kinds = useId();
  const title = useDocTitle()(doc);
  const [over, setOver] = useState(false);

  if (held) {
    return (
      <>
        <span className="hp-asked-file" dir="ltr">
          {held.files.map((file) => file.name).join(', ')}
        </span>
        {held.state !== 'sending' && (
          <div className="hp-asked-acts">
            <Button type="button" size="sm" disabled={disabled} onClick={held.state === 'confirm' ? onConfirm : onRetry}>
              {t(held.state === 'confirm' ? 'hosted.review.action.confirm' : 'hosted.home.retry')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onRemove}>
              {t('hosted.asked.remove')}
            </Button>
          </div>
        )}
      </>
    );
  }

  const drag = (event: DragEvent, on: boolean) => {
    event.preventDefault();
    setOver(on && !disabled);
  };
  return (
    <div
      className={`hp-asked-drop${wide ? ' hp-asked-drop--wide' : ''}${over ? ' hp-asked-drop--over' : ''}`}
      onDragOver={(event) => drag(event, true)}
      onDragLeave={(event) => drag(event, false)}
      onDrop={(event) => {
        drag(event, false);
        if (!disabled) onFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <button type="button" className="hp-asked-choose press" disabled={disabled} aria-describedby={kinds} aria-label={`${t('hosted.statements.chooseFile')}: ${title}`} onClick={() => input.current?.click()}>
        <b>{t('hosted.statements.chooseFile')}</b>
      </button>
      <small id={kinds}>{t('hosted.asked.kinds')}</small>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept={FILE_ACCEPT}
        data-testid="asked-file"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          onFiles(files);
        }}
      />
    </div>
  );
}
