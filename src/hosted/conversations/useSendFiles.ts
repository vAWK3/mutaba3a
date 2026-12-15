import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { putWithProgress } from '../data/receiptUpload';
import type { Pending } from './conversationFiles';
import { conversationsApi, type Conversation, type ThreadFile, type ThreadRef } from './conversationsApi';
import { CONVERSATIONS_KEY, INBOX_KEY, trackConversation } from './useConversations';

/**
 * MUT-1999: sends the files of the preview step, one message each in order (the text on the first). An upload runs at
 * Send: start, PUT to the signed URL, complete. A file already in MTB3A is a READY file and only goes in its message.
 * A file that is in stays done when a later one fails: Send turns into Retry and carries on from the failed one, with the
 * same idempotency key so a message the server already took is not written twice.
 */
export interface SendFilesOptions {
  thread: ThreadRef;
  conversationKey: readonly unknown[];
  onSent: (message: Conversation['messages'][number], deferredUntil: string | null) => void;
}

export interface SendState {
  sending: boolean;
  /** Per file: upload percent while it uploads. */
  progress: Record<string, number>;
  failure: ApiError | Error | null;
}

export function useSendFiles({ thread, conversationKey, onSent }: SendFilesOptions) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SendState>({ sending: false, progress: {}, failure: null });
  const keys = useRef(new Map<string, string>());
  const uploaded = useRef(new Map<string, ThreadFile>());

  const send = async (files: readonly Pending[], caption: string, onFileDone: (key: string) => void): Promise<boolean> => {
    setState({ sending: true, progress: {}, failure: null });
    let text = caption.trim();
    try {
      for (const pending of files) {
        const file = await ensureFile(pending);
        const keyOf = `${pending.key}:${text}`;
        const idempotencyKey = keys.current.get(keyOf) ?? crypto.randomUUID();
        keys.current.set(keyOf, idempotencyKey);
        const answer = thread.side === 'client' ? await conversationsApi.write(thread.threadId, text, idempotencyKey, undefined, file.id) : await conversationsApi.writeAsAccountant(thread.profileId, thread.threadId, text, idempotencyKey, file.id);
        trackConversation('accountant_thread_message_sent', { side: thread.side, deferred: answer.deferredUntil !== null, has_file: true, source: pending.source === 'upload' ? 'upload' : 'document' });
        queryClient.setQueryData<Conversation>(conversationKey, (old) => (old ? { ...old, messages: [...old.messages, answer.message], lastMessageAt: answer.message.createdAt } : old));
        void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
        void queryClient.invalidateQueries({ queryKey: INBOX_KEY });
        onSent(answer.message, answer.deferredUntil);
        text = '';
        onFileDone(pending.key);
      }
      setState({ sending: false, progress: {}, failure: null });
      return true;
    } catch (error) {
      setState({ sending: false, progress: {}, failure: error instanceof Error ? error : new Error('send') });
      return false;
    }
  };

  async function ensureFile(pending: Pending): Promise<ThreadFile> {
    if (pending.source === 'document') return pending.ready;
    const done = uploaded.current.get(pending.key);
    if (done) return done;
    const started = await conversationsApi.startFile(thread, { filename: pending.file.name, mimeType: pending.file.type as ThreadFile['mimeType'], sizeBytes: pending.file.size });
    await putWithProgress(started.upload.url, started.upload.headers, pending.file, (percent) => setState((old) => ({ ...old, progress: { ...old.progress, [pending.key]: percent } })));
    const complete = await conversationsApi.completeFile(thread, started.file!.id);
    uploaded.current.set(pending.key, complete);
    return complete;
  }

  return { state, send, clearFailure: () => setState((old) => ({ ...old, failure: null })) };
}
