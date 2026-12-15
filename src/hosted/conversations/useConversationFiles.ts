import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { conversationsApi, type ThreadRef } from './conversationsApi';

/** MUT-1999: the document picker's list (never cached: what is clean can change) and a file's signed link. */
export function useFileSources(thread: ThreadRef) {
  return useInfiniteQuery({
    queryKey: ['conversations', 'file-sources', thread.threadId],
    queryFn: ({ pageParam, signal }) => conversationsApi.fileSources(thread, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
}

export function useThreadFileUrl(thread: ThreadRef, fileId: string, disposition: 'inline' | 'attachment', enabled: boolean) {
  return useQuery({
    queryKey: ['conversations', 'file-url', thread.threadId, fileId, disposition],
    enabled,
    retry: false,
    staleTime: 10 * 60_000,
    queryFn: () => conversationsApi.fileDownload(thread, fileId, disposition),
  });
}
