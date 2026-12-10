import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type ClientNumbering, type ClientTaxIdentity, type UpdateClientNumberingRequest, type UpdateClientRecordRequest, type UpdateTaxIdentityRequest } from '../api/client';
import { CLIENT_BOOKS_KEY } from './clientBooksQueries';

/**
 * MUT-1412 (epic MUT-1400, ADR-474): the accountant's reads and writes of one client's registration details, number and
 * notes, and of their own numbering ranges. The identity is read through the accountant's door (`/v1/clients/{id}/...`),
 * never the owner's; a write answers with the identity now, and the desk list is read again because its rows carry the
 * same fields.
 */
const STALE_MS = 30_000;
export const clientIdentityKey = (profileId: string) => ['clientIdentity', profileId] as const;
export const NUMBERING_KEY = ['clientNumbering'] as const;

export function useClientIdentity(profileId: string, enabled = true) {
  return useQuery({ queryKey: clientIdentityKey(profileId), queryFn: ({ signal }) => api.clientTaxIdentity(profileId, signal), enabled, staleTime: STALE_MS });
}

export function useUpdateClientIdentity(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: UpdateTaxIdentityRequest; version: number }) => api.updateClientTaxIdentity(profileId, body, version),
    onSuccess: (identity: ClientTaxIdentity) => {
      queryClient.setQueryData(clientIdentityKey(profileId), identity);
      void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY });
    },
  });
}

/** Opening a client clears «غيّره العميل» for this accountant only; the page shows what it read, the next read is clean. */
export function useMarkClientIdentitySeen(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.clientIdentitySeen(profileId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY }),
  });
}

/** The full ID number: an audited read, asked for only when the accountant taps Show or Copy on the ID. */
export function useRevealClientId(profileId: string) {
  return useMutation({ mutationFn: () => api.clientIdNumber(profileId).then((r) => r.idNumber) });
}

export function useSetClientRecord(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: UpdateClientRecordRequest; version: number }) => api.setClientRecord(profileId, body, version),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY }),
  });
}

/** The number to propose ("Use 204"), read while the client has none or one out of range; nothing is saved by asking. */
export function useClientNumberProposal(profileId: string, enabled: boolean) {
  return useQuery({ queryKey: ['clientNumberProposal', profileId] as const, queryFn: () => api.nextClientNumber(profileId), enabled, staleTime: 0 });
}

export function useClientNumbering(enabled = true) {
  return useQuery({ queryKey: NUMBERING_KEY, queryFn: ({ signal }) => api.clientNumbering(signal), enabled, staleTime: STALE_MS });
}

export function useSetClientNumbering() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateClientNumberingRequest) => api.setClientNumbering(body),
    onSuccess: (numbering: ClientNumbering) => {
      queryClient.setQueryData(NUMBERING_KEY, numbering);
      void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY });
    },
  });
}
