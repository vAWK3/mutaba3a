import { useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getLocale, useLanguage, useT } from '../../lib/i18n/core';
import { ApiError } from '../api/client';
import { CLOCK_24H } from '../format/dates';
import { DESK_ZONE } from '../support/when';
import { AttachMenu } from './AttachMenu';
import { pendingDocument, pendingUpload, planPick, type Pending } from './conversationFiles';
import { conversationsApi, type FileSourceItem, type ThreadRef } from './conversationsApi';
import { DocumentPicker } from './DocumentPicker';
import { PreviewBody, PreviewFooter } from './FilePreviewStep';
import { useSendFiles } from './useSendFiles';

/**
 * MUT-1999 (layout B): everything the plus does, for the conversation drawer. The composer holds the plus; a pick swaps the
 * drawer's body for the document picker or the preview step (the file large, one line for a message, Send) and its footer
 * for that step's; Back or a finished send returns to the thread. Both sides use it; only the routes differ (`ThreadRef`).
 */
type Step = 'none' | 'documents' | 'preview';

export interface AttachFlowInput {
  thread: ThreadRef | null;
  conversationKey: readonly unknown[];
  /** The composer's own failure text for a refusal the drawer knows (a block, a rate limit, an ended conversation). */
  describe: (error: unknown) => string | null;
  /** The plus is for someone who may write here (an ended or blocked conversation has no composer). */
  canWrite: boolean;
  onSent: (messageId: string, deferredUntil: string | null) => void;
}

export interface AttachFlow {
  step: Step;
  /** The plus, for the composer's row; null where nothing can be added. */
  attach: ReactNode;
  /** A refused file, above the composer or in the preview step. */
  notice: string | null;
  body: ReactNode;
  footer: ReactNode;
}

export function useAttachFlow({ thread, conversationKey, describe, canWrite, onSent }: AttachFlowInput): AttachFlow {
  const t = useT();
  const [step, setStep] = useState<Step>('none');
  const [files, setFiles] = useState<Pending[]>([]);
  const [selected, setSelected] = useState(0);
  const [caption, setCaption] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);
  const [pickFailed, setPickFailed] = useState(false);
  const sender = useSendFiles({ thread: thread ?? { side: 'client', threadId: '' }, conversationKey, onSent: (message, deferred) => onSent(message.id, deferred) });

  const reset = () => {
    setStep('none');
    setFiles([]);
    setSelected(0);
    setCaption('');
    setNotice(null);
    setPickFailed(false);
    sender.clearFailure();
  };

  const onFiles = (picked: File[]) => {
    const plan = planPick(picked);
    const first = plan.problems[0];
    setNotice(first ? t(first.problem === 'tooLarge' ? 'hosted.invoices.errors.tooLarge' : 'hosted.invoices.errors.invalidType', { name: first.name }) : plan.overCap > 0 ? t('hosted.conv.files.tooMany') : null);
    if (plan.accepted.length === 0) return;
    setFiles(plan.accepted.map(pendingUpload));
    setSelected(0);
    setStep('preview');
  };

  const pickDocument = async (item: FileSourceItem) => {
    if (!thread) return;
    setPicking(item.sourceId);
    setPickFailed(false);
    try {
      const ready = await conversationsApi.fileFromSource(thread, item.sourceId);
      setFiles([pendingDocument(item, ready!)]);
      setSelected(0);
      setNotice(null);
      setStep('preview');
    } catch {
      setPickFailed(true);
    } finally {
      setPicking(null);
    }
  };

  const doSend = async () => {
    if (files.length === 0) return;
    const ok = await sender.send(files, caption, (key) => {
      setFiles((old) => old.filter((file) => file.key !== key));
      setCaption('');
      setSelected(0);
    });
    if (ok) reset();
  };

  const attach = canWrite && thread ? <AttachMenu onFiles={onFiles} onDocuments={() => setStep('documents')} /> : null;
  const failure = sender.state.failure;

  let body: ReactNode = null;
  let footer: ReactNode = null;
  if (step === 'documents' && thread) {
    body = <DocumentPicker thread={thread} picking={picking} failed={pickFailed} onPick={(item) => void pickDocument(item)} onBack={reset} />;
  } else if (step === 'preview' && thread) {
    body = (
      <PreviewBody
        thread={thread}
        files={files}
        selected={selected}
        busy={sender.state.sending}
        onSelect={setSelected}
        onRemove={(key) => {
          const rest = files.filter((file) => file.key !== key);
          setFiles(rest);
          setSelected(0);
          if (rest.length === 0) reset();
        }}
        onBack={reset}
        notice={notice}
      />
    );
    footer = <PreviewFooter caption={caption} onCaption={setCaption} onSend={() => void doSend()} sending={sender.state.sending} count={files.length} progress={sender.state.progress} failure={failure} describe={describe} />;
  }
  return { step, attach, notice: step === 'none' ? notice : null, body, footer };
}

/** The failure line for a refused write, shared by the text composer and the file step: a block, a rate limit's time. */
export function useSendErrorText({ conversationKey, onBlocked }: { conversationKey: readonly unknown[]; onBlocked: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  return useMemo(
    () => (error: unknown): string | null => {
      if (error instanceof ApiError && error.code === 'THREAD_BLOCKED') {
        onBlocked();
        return t('hosted.conv.notReaching');
      }
      if (error instanceof ApiError && error.status === 429) {
        const at = new Date(Date.now() + (error.retryAfterSeconds ?? 3600) * 1000).toISOString();
        const time = new Intl.DateTimeFormat(getLocale(language), { hour: '2-digit', minute: '2-digit', timeZone: DESK_ZONE, ...CLOCK_24H }).format(new Date(at));
        return t('hosted.support.err.rate', { time });
      }
      if (error instanceof ApiError && error.code === 'THREAD_ENDED') void queryClient.invalidateQueries({ queryKey: [...conversationKey] });
      return null;
    },
    [t, language, queryClient, conversationKey, onBlocked],
  );
}
