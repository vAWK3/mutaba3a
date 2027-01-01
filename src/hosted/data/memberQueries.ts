import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type FirmRole, type ProfileMember, type ProfileMembers } from '../api/client';
import { trackOfficePayrollAccessChanged } from '../analytics/clientManagerAnalytics';
import { withPayroll, withRole, withTeamRole, withoutMember } from '../pages/members/memberRules';
import { ME_KEY, profileKey } from '../session/me';
import type { Language } from '../../lib/i18n/types';

/**
 * MUT-1130: the Members page's server state under the profile's keys, so a profile switch or sign-out drops it with the
 * rest. A role change is optimistic (the select shows the new role at once; the page's Undo toast writes the old one
 * back); a failure puts the list back as the server has it.
 */

export const membersKey = (profileId: string) => profileKey(profileId, 'members');

export function useMembers(profileId: string) {
  return useQuery({ queryKey: membersKey(profileId), queryFn: ({ signal }) => api.profileMembers(profileId, signal), retry: false });
}

function useRefresh(profileId: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: membersKey(profileId) });
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
  };
}

export function useInviteMember(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: (body: { email: string; role: FirmRole; locale: Language; earlierAccess: 'ASK' | 'NEW_ONLY' }) => api.inviteFirmMember(profileId, body),
    onSettled: refresh,
  });
}

export function useResendInvite(profileId: string) {
  const refresh = useRefresh(profileId);
  return useMutation({ mutationFn: (invitationId: string) => api.resendFirmInvite(profileId, invitationId), onSettled: refresh });
}

export function useRevokeInvite(profileId: string) {
  const queryClient = useQueryClient();
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: (member: ProfileMember) => api.revokeFirmInvite(profileId, member.invitationId ?? ''),
    onSuccess: (_done, member) => queryClient.setQueryData<ProfileMembers>(membersKey(profileId), (list) => (list ? withoutMember(list, member) : list)),
    onSettled: refresh,
  });
}

export function useChangeRole(profileId: string) {
  const queryClient = useQueryClient();
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: FirmRole }) => api.setMemberRole(profileId, userId, role),
    onMutate: async ({ userId, role }) => {
      await queryClient.cancelQueries({ queryKey: membersKey(profileId) });
      queryClient.setQueryData<ProfileMembers>(membersKey(profileId), (list) => (list ? withRole(list, userId, role) : list));
    },
    onSettled: refresh,
  });
}

/** MUT-1893: gives somebody on the business's Barmajiyat team their first role, or (null, the Undo) takes it back. Optimistic, like a role change. */
export function useTeamRole(profileId: string) {
  const queryClient = useQueryClient();
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: FirmRole | null }) => {
      if (role) await api.addTeamMember(profileId, { userId, role });
      else await api.removeMember(profileId, userId);
    },
    onMutate: async ({ userId, role }) => {
      await queryClient.cancelQueries({ queryKey: membersKey(profileId) });
      queryClient.setQueryData<ProfileMembers>(membersKey(profileId), (list) => (list ? withTeamRole(list, userId, role) : list));
    },
    onSettled: refresh,
  });
}

/** MUT-2574: whether a staff member opens clients' payroll, on an accountant's office. Optimistic, like the role. */
export function useSetMemberPayroll(profileId: string) {
  const queryClient = useQueryClient();
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: ({ userId, on }: { userId: string; on: boolean }) => api.setMemberPayroll(userId, on),
    onMutate: async ({ userId, on }) => {
      await queryClient.cancelQueries({ queryKey: membersKey(profileId) });
      queryClient.setQueryData<ProfileMembers>(membersKey(profileId), (list) => (list ? withPayroll(list, userId, on) : list));
    },
    onSuccess: (_done, { on }) => trackOfficePayrollAccessChanged(on),
    onSettled: refresh,
  });
}

export function useRemoveMember(profileId: string) {
  const queryClient = useQueryClient();
  const refresh = useRefresh(profileId);
  return useMutation({
    mutationFn: (member: ProfileMember) => api.removeMember(profileId, member.userId ?? ''),
    onSuccess: (_done, member) => queryClient.setQueryData<ProfileMembers>(membersKey(profileId), (list) => (list ? withoutMember(list, member) : list)),
    onSettled: refresh,
  });
}
