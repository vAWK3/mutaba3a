import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type BusinessPaperKind, type BusinessPaperRow, type BusinessPaperTypeRequest } from '../api/client';
import { trackPaperSaved } from '../analytics/businessPaperAnalytics';
import { profileKey } from '../session/me';
import { putToSignedUrl } from './receiptUpload';
import type { LinkDays } from './paperRules';

/** MUT-2224 (epic MUT-2005, server MUT-2012): the business papers' hooks. A 404 means BUSINESS_PAPERS is off for this person. */
export const papersKey = (profileId: string) => profileKey(profileId, 'business-papers');
export const paperLinksKey = (profileId: string) => profileKey(profileId, 'business-paper-links');

export function usePapers(profileId: string, enabled = true) {
  return useQuery({ queryKey: papersKey(profileId), queryFn: ({ signal }) => api.businessPapers(profileId, signal), enabled, retry: false });
}

/** MUT-2400: the accountant's own types; a 404 means there are none to offer this person here. */
export function usePaperTypes(profileId: string, enabled: boolean) {
  return useQuery({ queryKey: profileKey(profileId, 'business-paper-types'), queryFn: ({ signal }) => api.businessPaperTypes(profileId, signal), enabled, retry: false });
}

/** MUT-2400: saves a new name (or takes one of the types) and puts it on this client in one step. */
export function useAddPaperType(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: BusinessPaperTypeRequest) => api.addBusinessPaperType(profileId, body),
    onSuccess: () =>
      Promise.all([queryClient.invalidateQueries({ queryKey: papersKey(profileId) }), queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'business-paper-types') })]),
  });
}

export function usePaperLinks(profileId: string, enabled = true) {
  return useQuery({ queryKey: paperLinksKey(profileId), queryFn: ({ signal }) => api.businessPaperLinks(profileId, signal), enabled });
}

function useRefetchPapers(profileId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: papersKey(profileId) });
    void queryClient.invalidateQueries({ queryKey: paperLinksKey(profileId) });
  };
}

export interface SavePaperInput {
  row: BusinessPaperRow;
  /** A new file; absent, only the dates change (PATCH). */
  file?: File;
  issuedOn: string | null;
  expiresOn: string | null;
}

/** Start, PUT the bytes, complete, then save the file as the kind's current paper (a replacement revokes its open links). */
export async function savePaper(profileId: string, input: SavePaperInput): Promise<void> {
  const { row, file, issuedOn, expiresOn } = input;
  if (!file) {
    await api.updateBusinessPaperDates(profileId, row.kind, { issuedOn, expiresOn });
    return;
  }
  const { fileId, upload } = await api.startBusinessPaperUpload(profileId, row.kind, { filename: file.name, mimeType: file.type, sizeBytes: file.size });
  await putToSignedUrl(upload.url, upload.headers, file);
  await api.completeBusinessPaperUpload(profileId, fileId);
  await api.saveBusinessPaper(profileId, row.kind, { attachmentId: fileId, issuedOn, expiresOn });
  trackPaperSaved({ kind: row.kind, hasExpiry: expiresOn !== null, replaced: row.paper !== null });
}

export function useSavePaper(profileId: string) {
  const refetch = useRefetchPapers(profileId);
  return useMutation({ mutationFn: (input: SavePaperInput) => savePaper(profileId, input), onSuccess: refetch });
}

export function useRemovePaper(profileId: string) {
  const refetch = useRefetchPapers(profileId);
  return useMutation({ mutationFn: (kind: BusinessPaperKind) => api.removeBusinessPaper(profileId, kind), onSuccess: refetch });
}

export function useRestorePaper(profileId: string) {
  const refetch = useRefetchPapers(profileId);
  return useMutation({ mutationFn: (kind: BusinessPaperKind) => api.restoreBusinessPaper(profileId, kind), onSuccess: refetch });
}

export function useCreatePaperLink(profileId: string) {
  const refetch = useRefetchPapers(profileId);
  return useMutation({ mutationFn: ({ kind, days }: { kind: BusinessPaperKind; days: LinkDays }) => api.createBusinessPaperLink(profileId, kind, days), onSuccess: refetch });
}

export function useRevokePaperLink(profileId: string) {
  const refetch = useRefetchPapers(profileId);
  return useMutation({ mutationFn: (linkId: string) => api.revokeBusinessPaperLink(profileId, linkId), onSuccess: refetch });
}

/** Opens the current paper's file: a signed link that works two minutes. */
export async function openPaperFile(profileId: string, kind: BusinessPaperKind): Promise<void> {
  const { url } = await api.businessPaperFile(profileId, kind);
  window.open(url, '_blank', 'noopener');
}
