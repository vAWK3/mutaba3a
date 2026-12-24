import { useMutation, useQueryClient } from '@tanstack/react-query';
import { trackNoteMark, type NoteMarkSource } from '../analytics/noteMark';
import { api, type IssuedDocument } from '../api/client';
import { useToast } from '../components/Toast';
import { profileKey } from '../session/me';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { issuedKey } from './issuedQueries';

/**
 * MUT-2568 (ADR-770): a delivery note marked not for invoice, or brought back, with "not for invoice"'s own words and Undo
 * (MUT-660). The note never changes, so only the lists that ask whether it waits for an invoice are read again.
 */
export function useNoteMark(profileId: string) {
  const { t } = useLanguage();
  const tp = useTp();
  const toast = useToast();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (vars: { documentId: string; value: boolean; source: NoteMarkSource }): Promise<IssuedDocument> => api.setNoteNotForInvoice(profileId, vars.documentId, vars.value),
    onSuccess: (doc, vars) => {
      queryClient.setQueryData(issuedKey(profileId, 'doc', doc.id), (old: IssuedDocument | undefined) => (old ? { ...old, ...doc } : doc));
      trackNoteMark(vars.value, vars.source);
    },
    onError: () => toast(t('hosted.documentsDue.markFailed')),
    onSettled: () => {
      for (const scope of ['issued', 'documents-due']) void queryClient.invalidateQueries({ queryKey: profileKey(profileId, scope) });
    },
  });
  const set = (documentId: string, value: boolean, source: NoteMarkSource) =>
    mutation.mutate(
      { documentId, value, source },
      {
        onSuccess: () =>
          toast(value ? tp('hosted.documentsDue.toastMarked', 1) : tp('hosted.documentsDue.toastBack', 1), {
            tone: 'info',
            action: { label: t('hosted.documentsDue.undo'), onAction: () => mutation.mutate({ documentId, value: !value, source: 'toast' }) },
          }),
      },
    );
  return { set, busy: mutation.isPending };
}
