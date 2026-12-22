import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, type CollectionLevel, type ContactAttemptRequest, type Currency, type CustomerCollections, type PauseCollectionRequest, type PutCollectionPolicyRequest, type CollectionEvidenceKind } from '../api/client';
import { profileKey } from '../session/me';
import { homeReadKey } from './profileHomeQueries';
import { putToSignedUrl } from './receiptUpload';
import { runKey, stagesOfLevel, type RunView } from './collectionRules';

/**
 * MUT-2324 (epic MUT-2321): the portal's Collections hooks. A write refreshes what shows it: the customer's collections,
 * the profile's runs and Home's read.
 */

export const collectionKey = (profileId: string, customerId: string) => profileKey(profileId, 'collections', 'customer', customerId);
const runsKey = (profileId: string) => profileKey(profileId, 'collections', 'runs');
const policyKey = (profileId: string) => profileKey(profileId, 'collections', 'policy');

export function invalidateCollections(queryClient: QueryClient, profileId: string, customerId?: string) {
  void queryClient.invalidateQueries({ queryKey: customerId ? collectionKey(profileId, customerId) : profileKey(profileId, 'collections') });
  void queryClient.invalidateQueries({ queryKey: runsKey(profileId) });
  void queryClient.invalidateQueries({ queryKey: homeReadKey(profileId) });
}

export function useCustomerCollections(profileId: string, customerId: string, enabled = true) {
  return useQuery({
    queryKey: collectionKey(profileId, customerId),
    queryFn: ({ signal }) => api.customerCollections(profileId, customerId, signal),
    enabled,
  });
}

/** Every running or paused collection of the profile, keyed by customer and currency (all pages), and the closed files' keys. */
export function useRuns(profileId: string, enabled: boolean) {
  return useQuery({
    queryKey: runsKey(profileId),
    enabled,
    queryFn: async ({ signal }) => {
      const runs = new Map<string, RunView>();
      const closed = new Set<string>();
      for (const state of ['active', 'paused'] as const) {
        let cursor: string | undefined;
        do {
          const page = await api.collections(profileId, { state, cursor, limit: 100 }, signal);
          for (const item of page.items) runs.set(runKey(item.customerId, item.currency), item);
          for (const file of page.closedFiles ?? []) closed.add(runKey(file.customerId, file.currency));
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
      }
      return { runs, closed };
    },
  });
}

export function useCollectionPolicy(profileId: string, enabled: boolean) {
  return useQuery({ queryKey: policyKey(profileId), queryFn: ({ signal }) => api.collectionPolicy(profileId, signal), enabled });
}

export function useSaveCollectionPolicy(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ version, body }: { version: number; body: PutCollectionPolicyRequest }) => api.saveCollectionPolicy(profileId, version, body),
    onSuccess: (policy) => {
      queryClient.setQueryData(policyKey(profileId), policy);
      invalidateCollections(queryClient, profileId);
    },
    onError: () => void queryClient.invalidateQueries({ queryKey: policyKey(profileId) }),
  });
}

/** Optimistic (the track morphs on the press frame); a refusal puts the old level back. */
export function useSetLevel(profileId: string, customerId: string) {
  const queryClient = useQueryClient();
  const key = collectionKey(profileId, customerId);
  return useMutation({
    mutationFn: (level: CollectionLevel) => api.setCollectionLevel(profileId, customerId, level),
    onMutate: async (level) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<CustomerCollections>(key);
      if (before) {
        const stages = stagesOfLevel(level);
        queryClient.setQueryData<CustomerCollections>(key, {
          ...before,
          level,
          // The running track morphs with it; lowering hides the file (its evidence is kept by the server).
          currencies: before.currencies.map((c) => ({
            ...c,
            sequence: c.sequence && { ...c.sequence, stages },
            case: level === 'REMINDERS' ? { available: false } : c.case,
          })),
        });
      }
      return { before };
    },
    onError: (_error, _level, context) => {
      if (context?.before) queryClient.setQueryData(key, context.before);
    },
    onSettled: () => invalidateCollections(queryClient, profileId, customerId),
  });
}

export function useCollectionActions(profileId: string) {
  const queryClient = useQueryClient();
  const done = (_data: unknown, { customerId }: { customerId: string }) => invalidateCollections(queryClient, profileId, customerId);
  const start = useMutation({ mutationFn: ({ customerId, currency, level }: { customerId: string; currency: Currency; level?: CollectionLevel | undefined }) => api.startCollection(profileId, customerId, currency, level), onSuccess: done });
  const pause = useMutation({ mutationFn: ({ customerId, currency, body }: { customerId: string; currency: Currency; body: PauseCollectionRequest }) => api.pauseCollection(profileId, customerId, currency, body), onSuccess: done });
  const resume = useMutation({ mutationFn: ({ customerId, currency }: { customerId: string; currency: Currency }) => api.resumeCollection(profileId, customerId, currency), onSuccess: done });
  const stop = useMutation({ mutationFn: ({ customerId, currency }: { customerId: string; currency: Currency }) => api.stopCollection(profileId, customerId, currency), onSuccess: done });
  const log = useMutation({ mutationFn: ({ customerId, body }: { customerId: string; body: ContactAttemptRequest }) => api.logCollectionContact(profileId, customerId, body), onSuccess: done });
  const closeFile = useMutation({ mutationFn: ({ customerId, currency }: { customerId: string; currency: Currency }) => api.closeCollectionFile(profileId, customerId, currency), onSuccess: done });
  const attach = useMutation({
    mutationFn: async ({ customerId, currency, kind, file }: { customerId: string; currency: Currency; kind: CollectionEvidenceKind; file: File }) => {
      const { evidenceId, upload } = await api.startCollectionEvidence(profileId, customerId, currency, { kind, filename: file.name, mimeType: file.type, sizeBytes: file.size, forAllCurrencies: kind === 'AGREEMENT' });
      await putToSignedUrl(upload.url, upload.headers, file);
      return api.completeCollectionEvidence(profileId, customerId, currency, evidenceId);
    },
    onSuccess: done,
  });
  return { start, pause, resume, stop, log, closeFile, attach };
}
