import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type IssuedDocumentNote } from '../api/client';
import { issuedKey } from './issuedQueries';

/**
 * MUT-1909 (epic MUT-1586): a document's log and its internal notes. Their keys sit under the document's own
 * (`issued/doc/<id>/events|notes`), so what refetches the document (a send, a payment, a cancel) refetches its log too,
 * while the document itself never waits on them. The panel's own Retry asks again, so the queries never retry by themselves.
 */

export const eventsKey = (profileId: string, documentId: string) => issuedKey(profileId, 'doc', documentId, 'events');
export const notesKey = (profileId: string, documentId: string) => issuedKey(profileId, 'doc', documentId, 'notes');

export function useDocumentEvents(profileId: string, documentId: string, enabled = true) {
  return useQuery({ queryKey: eventsKey(profileId, documentId), queryFn: ({ signal }) => api.documentEvents(profileId, documentId, signal), retry: false, enabled });
}

export function useDocumentNotes(profileId: string, documentId: string, enabled = true) {
  return useQuery({ queryKey: notesKey(profileId, documentId), queryFn: ({ signal }) => api.documentNotes(profileId, documentId, signal), retry: false, enabled });
}

/** The notes as the list holds them: oldest first by when they were written, so a restored note lands where it was. */
const inOrder = (notes: IssuedDocumentNote[]) => [...notes].sort((a, b) => a.createdAt.localeCompare(b.createdAt));

/** Puts a note the server just answered with into the list at once; the refetch that follows only confirms it. */
function useNotesCache(profileId: string, documentId: string) {
  const queryClient = useQueryClient();
  const key = notesKey(profileId, documentId);
  return {
    put: (note: IssuedDocumentNote) =>
      queryClient.setQueryData<{ items: IssuedDocumentNote[] }>(key, (old) => ({ items: inOrder([...(old?.items ?? []).filter((n) => n.id !== note.id), note]) })),
    drop: (noteId: string) => queryClient.setQueryData<{ items: IssuedDocumentNote[] }>(key, (old) => (old ? { items: old.items.filter((n) => n.id !== noteId) } : old)),
    refetch: () => void queryClient.invalidateQueries({ queryKey: key }),
  };
}

export function useAddDocumentNote(profileId: string, documentId: string) {
  const cache = useNotesCache(profileId, documentId);
  return useMutation({
    mutationFn: ({ body, key }: { body: string; key: string }) => api.addDocumentNote(profileId, documentId, body, key),
    onSuccess: (note) => {
      cache.put(note);
      cache.refetch();
    },
  });
}

export function useEditDocumentNote(profileId: string, documentId: string) {
  const cache = useNotesCache(profileId, documentId);
  return useMutation({
    mutationFn: ({ noteId, body }: { noteId: string; body: string }) => api.editDocumentNote(profileId, documentId, noteId, body),
    onSuccess: (note) => {
      cache.put(note);
      cache.refetch();
    },
    // A stale screen (someone else's note) or a note already gone: read the list again.
    onError: () => cache.refetch(),
  });
}

export function useDeleteDocumentNote(profileId: string, documentId: string) {
  const cache = useNotesCache(profileId, documentId);
  return useMutation({
    mutationFn: ({ noteId }: { noteId: string }) => api.deleteDocumentNote(profileId, documentId, noteId),
    onSuccess: (_void, { noteId }) => {
      cache.drop(noteId);
      cache.refetch();
    },
    onError: () => cache.refetch(),
  });
}

export function useRestoreDocumentNote(profileId: string, documentId: string) {
  const cache = useNotesCache(profileId, documentId);
  return useMutation({
    mutationFn: ({ noteId }: { noteId: string }) => api.restoreDocumentNote(profileId, documentId, noteId),
    onSuccess: (note) => {
      cache.put(note);
      cache.refetch();
    },
    onError: () => cache.refetch(),
  });
}
