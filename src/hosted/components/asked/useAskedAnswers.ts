import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { trackPortal } from '../../analytics/portalAnalytics';
import { api, ApiError, apiErrorReason } from '../../api/client';
import { prepareFiles, type FileRefusal, type OwnRequest } from '../../data/askedRules';
import { askedKey, askedOneKey } from '../../data/askedQueries';
import { profileKey } from '../../session/me';

/**
 * MUT-2690: sending a document and declining. An office's first answer is refused with CONFIRM_FIRST (or CANNOT_CONFIRM
 * with no email): the answer is held, the code step opens, and after the code the same files go under the same key.
 */
export interface Held {
  files: File[];
  key: string;
  state: 'confirm' | 'sending' | 'failed';
}
export type DeclineChoice = 'NOT_AVAILABLE' | 'NOT_FOR_ME' | 'OTHER';
export interface NeedsCode {
  /** Masked; null where there is no email on the request, so only the accountant's link is left. */
  email: string | null;
}
export type Note = FileRefusal | 'unreadable' | 'already' | 'refused' | 'makhzan';

export function useAskedAnswers(profileId: string, requestId: string) {
  const queryClient = useQueryClient();
  const [held, setHeld] = useState<ReadonlyMap<string, Held>>(new Map());
  const [notes, setNotes] = useState<ReadonlyMap<string, Note>>(new Map());
  const [needsCode, setNeedsCode] = useState<NeedsCode | null>(null);
  const emailAsked = useRef<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [declineProblem, setDeclineProblem] = useState(false);
  const [landed, setLanded] = useState<ReadonlySet<string>>(new Set());
  const decline = useRef<{ reason: DeclineChoice; key: string; waiting: boolean } | null>(null);

  const put = <V,>(set: (update: (map: ReadonlyMap<string, V>) => ReadonlyMap<string, V>) => void, id: string, value: V | null) =>
    set((map) => {
      const next = new Map(map);
      if (value === null) next.delete(id);
      else next.set(id, value);
      return next;
    });

  /** The answer is the request as it now is; Home and Waiting for you follow. */
  const took = (request: OwnRequest) => {
    queryClient.setQueryData(askedOneKey(profileId, requestId), { ...request, fresh: true });
    void queryClient.invalidateQueries({ queryKey: askedKey(profileId), exact: true });
    void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'waiting') });
    void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'home-read') });
  };
  const readAgain = () => void queryClient.invalidateQueries({ queryKey: askedOneKey(profileId, requestId) });

  const codeFor = (error: unknown): boolean => {
    if (!(error instanceof ApiError)) return false;
    const reason = apiErrorReason(error);
    if (reason === 'CONFIRM_FIRST') emailAsked.current = (error.details as { email?: string | null }).email ?? null;
    else if (reason === 'CANNOT_CONFIRM') emailAsked.current = null;
    else return false;
    setNeedsCode({ email: emailAsked.current });
    return true;
  };

  const post = async (documentId: string, files: File[], key: string) => {
    put(setNotes, documentId, null);
    put<Held>(setHeld, documentId, { files, key, state: 'sending' });
    try {
      took(await api.sendOwnDocument(profileId, requestId, documentId, files, key));
      put<Held>(setHeld, documentId, null);
      setLanded((ids) => new Set(ids).add(documentId));
      void trackPortal('doc_request_document_sent', { source: 'file' });
    } catch (error) {
      if (codeFor(error)) return put<Held>(setHeld, documentId, { files, key, state: 'confirm' });
      const reason = error instanceof ApiError ? apiErrorReason(error) : undefined;
      const status = error instanceof ApiError ? error.status : 0;
      // Answered elsewhere, or the request ended: nothing left to send, so the request is read again.
      if (reason === 'ALREADY_SENT' || reason === 'REQUEST_CLOSED' || status === 402) {
        put<Held>(setHeld, documentId, null);
        if (reason === 'ALREADY_SENT') put<Note>(setNotes, documentId, 'already');
        return readAgain();
      }
      // The files themselves were refused: Try again would be refused too.
      if (status === 413 || status === 422) {
        put<Held>(setHeld, documentId, null);
        return put<Note>(setNotes, documentId, status === 413 ? 'tooBig' : reason === 'TOO_MANY_FILES' ? 'tooMany' : reason === 'WRONG_KIND' ? 'wrongKind' : 'refused');
      }
      put<Held>(setHeld, documentId, { files, key, state: 'failed' });
      if (reason === 'MAKHZAN_UNAVAILABLE') put<Note>(setNotes, documentId, 'makhzan');
    }
  };

  const choose = async (documentId: string, chosen: readonly File[]) => {
    if (chosen.length === 0) return;
    const ready = await prepareFiles(chosen);
    if ('refusal' in ready) return put<Note>(setNotes, documentId, ready.refusal);
    await post(documentId, ready.files, crypto.randomUUID());
  };

  const sendDecline = async () => {
    const asked = decline.current;
    if (!asked) return;
    setDeclining(true);
    setDeclineProblem(false);
    try {
      took(await api.declineOwnDocumentRequest(profileId, requestId, asked.reason, asked.key));
      decline.current = null;
      void trackPortal('doc_request_declined', { reason: asked.reason.toLowerCase() });
    } catch (error) {
      if (codeFor(error)) asked.waiting = true;
      else if (error instanceof ApiError && apiErrorReason(error) === 'REQUEST_CLOSED') readAgain();
      else setDeclineProblem(true);
    } finally {
      setDeclining(false);
    }
  };

  return {
    held,
    notes,
    needsCode,
    landed,
    declining,
    declineProblem,
    choose,
    retry: (documentId: string) => {
      const entry = held.get(documentId);
      if (entry) void post(documentId, entry.files, entry.key);
    },
    remove: (documentId: string) => put<Held>(setHeld, documentId, null),
    /** A held file's Confirm: back to the code, at the address it was first asked for. */
    openCode: () => setNeedsCode({ email: emailAsked.current }),
    /** Back from the code or from declining: files stay waiting, a decline is dropped (it was not sent). */
    leave: () => {
      decline.current = null;
      setDeclineProblem(false);
      setNeedsCode(null);
    },
    decline: (reason: DeclineChoice) => {
      // The same reason tried again is the same attempt.
      const key = decline.current?.reason === reason ? decline.current.key : crypto.randomUUID();
      decline.current = { reason, key, waiting: false };
      return sendDecline();
    },
    /** The code was right: what waited goes now, under the key it first had. A decline replaces the files that waited. */
    confirmed: async () => {
      setNeedsCode(null);
      if (decline.current?.waiting) {
        setHeld(new Map());
        return sendDecline();
      }
      for (const [documentId, entry] of held) if (entry.state === 'confirm') await post(documentId, entry.files, entry.key);
    },
  };
}
export type AskedAnswers = ReturnType<typeof useAskedAnswers>;
