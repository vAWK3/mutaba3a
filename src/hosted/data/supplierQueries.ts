import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type SupplierOverviewItem } from '../api/client';
import { profileKey } from '../session/me';
import { everyPage } from './queries';

/** MUT-2551: the Suppliers list and Add supplier. */

export function useSupplierOverview(profileId: string, filters: { q?: string | undefined; filter?: 'to-pay' | undefined; category?: string | undefined }) {
  const q = filters.q?.trim() || undefined;
  return useInfiniteQuery({
    queryKey: profileKey(profileId, 'suppliers', q ?? '', filters.filter ?? '', filters.category ?? ''),
    queryFn: ({ pageParam, signal }) =>
      api.supplierOverview(profileId, { limit: 50, ...(q ? { q } : {}), ...(filters.filter ? { filter: filters.filter } : {}), ...(filters.category ? { categoryId: filters.category } : {}), ...(pageParam ? { cursor: pageParam } : {}) }, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    select: (data): { items: SupplierOverviewItem[]; total: number } => ({ items: data.pages.flatMap((p) => p.items), total: data.pages[0]?.total ?? 0 }),
  });
}

/** MUT-2539: every supplier by id, for a list's Supplier filter. Under `suppliers`, so adding one refreshes it. */
export function useSupplierDirectory(profileId: string) {
  return useQuery({
    queryKey: profileKey(profileId, 'suppliers', 'directory'),
    queryFn: () => everyPage((cursor) => api.supplierOverview(profileId, { limit: 100, ...(cursor ? { cursor } : {}) })),
    select: (items) => new Map(items.map((s) => [s.vendorId, { id: s.vendorId, name: s.name }])),
    staleTime: 30_000,
  });
}

export function useCreateSupplier(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; registrationNo?: string; phone?: string; email?: string; country?: string }) => api.createVendor(profileId, body),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'suppliers') }),
  });
}
