import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/Button';
import { ErrorIcon, OfflineIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { ApiError } from '../api/client';
import { SUPPORT_BODY_MAX } from './categories';

/**
 * The thread composer, shared by the support thread (MUT-1384) and accountant conversations (MUT-1712): a textarea and
 * Reply, one idempotency key per attempt (kept across a retry, dropped when the text changes), «Not sent» with Retry
 * under it when the call fails, the offline line when there is no network. `describe` lets a caller name its own
 * failure (a rate limit's time, a block); it returns the text to show or null for the generic line.
 */
export interface ReplyComposerProps {
  label: string;
  placeholder?: string;
  send: (body: string, idempotencyKey: string) => Promise<void>;
  describe?: (error: unknown) => string | null;
  maxLength?: number;
  /** MUT-1999: a control at the start of the button row (the conversation's plus). Absent: the row is Reply alone, as before. */
  attach?: ReactNode;
  /** MUT-1999: a line above the field (a file that was refused). */
  notice?: ReactNode;
}

export function ReplyComposer({ label, placeholder, send, describe, maxLength = SUPPORT_BODY_MAX, attach, notice }: ReplyComposerProps) {
  const t = useT();
  const fieldId = useId();
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<{ kind: 'offline' | 'send'; text: string | null } | null>(null);
  const key = useRef<string | null>(null);

  const submit = async () => {
    if (!body.trim() || sending) return;
    key.current ??= crypto.randomUUID();
    setSending(true);
    setFailure(null);
    try {
      await send(body.trim(), key.current);
      key.current = null;
      setBody('');
    } catch (error) {
      setFailure({ kind: error instanceof ApiError && error.code === 'NETWORK' ? 'offline' : 'send', text: describe?.(error) ?? null });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="hp-support-composer">
      {notice}
      {failure && (
        <div className="hp-banner hp-banner-error drawer-footer-banner" role="alert">
          {failure.kind === 'offline' ? <OfflineIcon className="hp-banner-icon" /> : <ErrorIcon className="hp-banner-icon" />}
          <span>{failure.text ?? t(failure.kind === 'offline' ? 'hosted.support.err.offline' : 'hosted.support.err.send')}</span>
        </div>
      )}
      <label htmlFor={fieldId} className="sr-only">
        {label}
      </label>
      <textarea
        id={fieldId}
        className="input"
        dir="auto"
        rows={2}
        maxLength={maxLength}
        placeholder={placeholder ?? label}
        value={body}
        onChange={(event) => {
          setBody(event.target.value);
          key.current = null;
        }}
      />
      <div className={attach ? 'hp-support-composer-row' : 'drawer-footer-right'}>
        {attach}
        <Button variant="primary" onClick={() => void submit()} disabled={!body.trim() || sending} isLoading={sending} keepLabelWhileLoading>
          {failure ? t('hosted.support.err.retry') : t('hosted.support.ask.send')}
        </Button>
      </div>
    </div>
  );
}
