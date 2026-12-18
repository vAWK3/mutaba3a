import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Schemas } from '../api/client';
import { profileKey } from '../session/me';

/** MUT-2217: the price list's reads and writes. The server (MUT-2007) owns the rules; a 404 means SAVED_ITEMS is off. */
const itemsKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'saved-items', ...rest);

export function useSavedItems(profileId: string, options: { q?: string; includeArchived?: boolean; enabled?: boolean } = {}) {
  const q = options.q?.trim() || undefined;
  return useQuery({
    queryKey: itemsKey(profileId, q ?? '', options.includeArchived === true),
    queryFn: ({ signal }) => api.savedItems(profileId, { ...(q ? { q } : {}), ...(options.includeArchived ? { includeArchived: 'true' as const } : {}), limit: 100 }, signal),
    enabled: options.enabled !== false,
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

export function useSavedItemMutations(profileId: string) {
  const queryClient = useQueryClient();
  const done = () => void queryClient.invalidateQueries({ queryKey: itemsKey(profileId) });
  return {
    create: useMutation({ mutationFn: (body: Schemas['CreateSavedItemRequest']) => api.createSavedItem(profileId, body), onSuccess: done }),
    update: useMutation({ mutationFn: (v: { item: Schemas['SavedItem']; body: Schemas['UpdateSavedItemRequest'] }) => api.updateSavedItem(profileId, v.item.id, v.item.version, v.body), onSuccess: done }),
    archive: useMutation({ mutationFn: (itemId: string) => api.archiveSavedItem(profileId, itemId), onSuccess: done }),
    restore: useMutation({ mutationFn: (itemId: string) => api.restoreSavedItem(profileId, itemId), onSuccess: done }),
  };
}
