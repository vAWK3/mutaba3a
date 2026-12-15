import { useId } from 'react';
import { BackIcon, CloseIcon, ErrorIcon, OfflineIcon } from '../../components/icons/generated';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { ApiError } from '../api/client';
import { SUPPORT_BODY_MAX } from '../support/categories';
import type { Pending } from './conversationFiles';
import type { ThreadRef } from './conversationsApi';
import { FileMeta, PendingPreview } from './ThreadFileView';

/**
 * MUT-1999 (layout B): the step between picking and sending. The drawer's body shows the file large; its footer has one
 * line for a message, Send, and Back (the head's arrow). With several files the first is shown and the rest sit in a strip
 * under it; each goes as its own message, the text on the first.
 */
export interface PreviewBodyProps {
  thread: ThreadRef;
  files: readonly Pending[];
  selected: number;
  busy: boolean;
  onSelect: (index: number) => void;
  onRemove: (key: string) => void;
  onBack: () => void;
  notice: string | null;
}

export function PreviewBody({ thread, files, selected, busy, onSelect, onRemove, onBack, notice }: PreviewBodyProps) {
  const t = useT();
  const current = files[Math.min(selected, files.length - 1)];
  if (!current) return null;
  return (
    <div className="hp-conv-step" data-testid="file-preview-step">
      <div className="hp-conv-step-head">
        <button type="button" className="hp-conv-more press" aria-label={t('hosted.conv.files.back')} disabled={busy} onClick={onBack} data-testid="preview-back">
          <BackIcon size={20} />
        </button>
        <div className="hp-conv-step-title">
          <bdi>{current.name}</bdi>
          <FileMeta file={current} />
        </div>
      </div>
      {notice && (
        <p className="hp-banner hp-banner-error" role="alert" data-testid="attach-notice">
          {notice}
        </p>
      )}
      <PendingPreview key={current.key} file={current.source === 'upload' ? current.file : null} thread={thread} stored={current.source === 'document' ? current.ready : null} />
      {files.length > 1 && (
        <ul className="hp-conv-strip" data-testid="file-strip">
          {files.map((file, index) => (
            <li key={file.key} className={index === selected ? 'hp-conv-strip-item hp-conv-strip-item--on' : 'hp-conv-strip-item'}>
              <button type="button" className="hp-conv-strip-pick press" onClick={() => onSelect(index)} aria-current={index === selected}>
                <bdi>{file.name}</bdi>
              </button>
              <button type="button" className="hp-conv-strip-remove press" aria-label={`${t('hosted.conv.files.remove')} ${file.name}`} disabled={busy} onClick={() => onRemove(file.key)}>
                <CloseIcon size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export interface PreviewFooterProps {
  caption: string;
  onCaption: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  count: number;
  progress: Record<string, number>;
  failure: Error | null;
  /** The text of a failure the drawer knows (a rate limit's time, a block); null for the generic line. */
  describe: (error: unknown) => string | null;
}

export function PreviewFooter({ caption, onCaption, onSend, sending, count, progress, failure, describe }: PreviewFooterProps) {
  const t = useT();
  const fieldId = useId();
  const offline = failure instanceof ApiError && failure.code === 'NETWORK';
  const percent = Object.values(progress)[0];
  return (
    <div className="hp-support-composer" data-testid="preview-footer">
      {failure && (
        <div className="hp-banner hp-banner-error drawer-footer-banner" role="alert">
          {offline ? <OfflineIcon className="hp-banner-icon" /> : <ErrorIcon className="hp-banner-icon" />}
          <span>{describe(failure) ?? t(offline ? 'hosted.support.err.offline' : 'hosted.support.err.send')}</span>
        </div>
      )}
      <label htmlFor={fieldId} className="sr-only">
        {t('hosted.conv.files.addMessage')}
      </label>
      <textarea id={fieldId} className="input" dir="auto" rows={1} maxLength={SUPPORT_BODY_MAX} placeholder={t('hosted.conv.files.addMessage')} value={caption} onChange={(event) => onCaption(event.target.value)} disabled={sending} data-testid="preview-caption" />
      <div className="drawer-footer-right">
        {sending && percent !== undefined && percent < 100 && <span className="hp-conv-progress" role="status">{t('hosted.invoices.upload.uploading', { percent })}</span>}
        <Button variant="primary" onClick={onSend} disabled={sending || count === 0} isLoading={sending} keepLabelWhileLoading data-testid="preview-send">
          {failure ? t('hosted.support.err.retry') : t('hosted.support.ask.send')}
        </Button>
      </div>
    </div>
  );
}
