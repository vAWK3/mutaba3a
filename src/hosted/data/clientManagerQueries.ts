import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { trackClientManagerReassigned, trackClientManagerSet, trackOfficeSetUp } from '../analytics/clientManagerAnalytics';
import { ME_KEY } from '../session/me';
import { CLIENT_BOOKS_KEY } from './clientBooksQueries';
import { membersKey } from './memberQueries';
import { managedCounts, managerChoices } from '../pages/client-books/managerRules';

/** MUT-1552: the office's people a client can be given to (the office profile's members, owners and bookkeepers). */
export function useManagerChoices(officeProfileId: string | null) {
  const members = useQuery({
    queryKey: membersKey(officeProfileId ?? ''),
    queryFn: ({ signal }) => api.profileMembers(officeProfileId!, signal),
    enabled: officeProfileId !== null,
    retry: false,
  });
  return { choices: members.data ? managerChoices(members.data.items) : [], ready: Boolean(members.data) };
}

/** MUT-1549's PUT /v1/clients/{id}/manager: a manager's user id, or null to give the client back to the owners. */
export function useSetClientManager() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ profileId, managerUserId }: { profileId: string; managerUserId: string | null }) => api.setClientManager(profileId, managerUserId),
    onSuccess: (_done, { managerUserId }) => trackClientManagerSet(managerUserId === null),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY }),
  });
}

/** MUT-1549's POST /v1/clients/manager-reassign: every client one member manages moves to another (null: the owners). */
export function useReassignClients() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { fromUserId: string; toUserId: string | null }) => api.reassignClientManagers(body),
    onSuccess: (done) => trackClientManagerReassigned(done.moved),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY }),
  });
}

/** MUT-1548's PUT /v1/accountant-office: name an owned Business profile, or a new one, as the office. */
export function useSetUpOffice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { profileId: string } | { name: string; defaultCurrency: string; timezone: string }) => api.setUpOffice(body),
    onSuccess: (_done, body) => trackOfficeSetUp('profileId' in body ? 'existing' : 'new'),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
      void queryClient.invalidateQueries({ queryKey: CLIENT_BOOKS_KEY });
    },
  });
}

/** MUT-1551: clients per manager on an office's Team page, or null off an office / until the desk has loaded. */
export function useOfficeCounts(isOffice: boolean): Map<string, number> | null {
  const books = useQuery({ queryKey: CLIENT_BOOKS_KEY, queryFn: ({ signal }) => api.clientBooks(signal), enabled: isOffice, staleTime: 30_000 });
  if (!isOffice || !books.data) return null;
  return managedCounts(books.data.items.map((client) => ({ client })));
}
