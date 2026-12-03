import { useState } from 'react';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, type CreateProfileRequest, type HostedProfile, type Me, type ProfileType, type UpdateProfileRequest } from '../api/client';
import { ME_KEY, profileKey } from '../session/me';
import { createAttemptKey, type AttemptKey } from './attemptKey';

/**
 * The profile writes (MUT-183, MUT-182 API). Profiles live in `/v1/me`, so
 * every write updates that cache directly from the server's answer and then
 * re-reads it in the background: a failed re-read can never strand the user
 * on "This profile isn't available" right after a create (eng review R2).
 */

/**
 * One create attempt per tab, not per drawer mount (eng review R6). The drawer
 * is URL-driven, so Back or Cancel can unmount it while a slow POST is still in
 * flight; reopening and saving the same profile must replay that POST, not mint
 * a new key and create a twin that permanently uses one of the capped slots.
 * A changed body or a success starts a new attempt; a page reload starts fresh.
 */
const createAttempt = createAttemptKey();

export function useProfileCreateAttempt(): AttemptKey {
  return createAttempt;
}

/** `me` with `profile` added; a replayed 201 (same id) changes nothing. */
export function withProfileAdded(me: Me | undefined, profile: HostedProfile): Me | undefined {
  if (!me || me.profiles.some((p) => p.id === profile.id)) return me;
  return {
    ...me,
    profiles: [...me.profiles, profile],
    limits: { ...me.limits, ownedProfiles: me.limits.ownedProfiles + (profile.owned ? 1 : 0) },
  };
}

/** `me` with `profile` replaced in place (a PATCH answer). */
export function withProfileReplaced(me: Me | undefined, profile: HostedProfile): Me | undefined {
  if (!me) return me;
  return { ...me, profiles: me.profiles.map((p) => (p.id === profile.id ? profile : p)) };
}

function refreshMe(queryClient: QueryClient) {
  void queryClient.invalidateQueries({ queryKey: ME_KEY });
}

export function useCreateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, idempotencyKey }: { body: CreateProfileRequest; idempotencyKey: string }) => api.createProfile(body, idempotencyKey),
    onSuccess: (profile) => {
      queryClient.setQueryData<Me>(ME_KEY, (me) => withProfileAdded(me, profile));
      refreshMe(queryClient);
    },
  });
}

export function useUpdateProfile(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ body, version }: { body: UpdateProfileRequest; version: number }) => api.updateProfile(profileId, body, version),
    onSuccess: (result) => {
      queryClient.setQueryData<Me>(ME_KEY, (me) => withProfileReplaced(me, result.profile));
      // A type change replaced the categories and uncategorized expenses: every figure under the profile may differ.
      if (result.typeChange) void queryClient.invalidateQueries({ queryKey: profileKey(profileId) });
      refreshMe(queryClient);
    },
  });
}

/**
 * MUT-300: the owner's request for firm features. The answer lives in
 * `/v1/me` (`firmRequestedAt`), so a success re-reads it rather than patching
 * the cache: the pane then shows Requested from the same source a reload would.
 */
export function useRequestFirm(profileId: string) {
  const queryClient = useQueryClient();
  const [attempt] = useState(createAttemptKey);
  return useMutation({
    mutationFn: () => api.requestFirm(profileId, attempt.keyFor({ profileId })),
    onSuccess: async () => {
      attempt.succeeded();
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}

/** `me` with one owner gone from a profile (MUT-373: the creator removed them), its other fields as they were. */
export function withOwnerRemoved(me: Me | undefined, profileId: string, userId: string): Me | undefined {
  if (!me) return me;
  return { ...me, profiles: me.profiles.map((p) => (p.id === profileId && p.owners ? { ...p, owners: p.owners.filter((o) => o.userId !== userId) } : p)) };
}

/** `me` without a profile the person left (MUT-373). A co-owned profile never counted toward their cap, so the count stays. */
export function withProfileLeft(me: Me | undefined, profileId: string): Me | undefined {
  if (!me) return me;
  return { ...me, profiles: me.profiles.filter((p) => p.id !== profileId) };
}

/**
 * MUT-373: leave a profile, or remove a co-owner from one you created. One attempt key per person named, reused
 * while the same request is retried (design review DR5): a retry after a dropped answer replays the first one.
 * The cache is the caller's to update, after its exit animation (DR6) or its navigation away (DR4).
 */
export function useRemoveProfileOwner(profileId: string) {
  const [attempt] = useState(createAttemptKey);
  return useMutation({
    mutationFn: (userId: string) => api.removeProfileOwner(profileId, userId, attempt.keyFor({ profileId, userId })),
    onSuccess: () => attempt.succeeded(),
  });
}

/** The server's count for a type change, read fresh at the moment of asking (plan §2.5). */
export function fetchTypeChangePreview(queryClient: QueryClient, profileId: string, to: ProfileType) {
  return queryClient.fetchQuery({
    queryKey: ['profile-type-change', profileId, to],
    queryFn: () => api.profileTypeChangePreview(profileId, to),
    staleTime: 0,
  });
}

/**
 * MUT-1099 (MUT-1098, MUT-834): the Owners section's writes. Each keeps one attempt key per intent while it is retried
 * (DR5) and re-reads `/v1/me`, where the owners, the invites and the handover live, once it lands.
 */
function useOwnersWrite<TArgs, TResult>(write: (args: TArgs, idempotencyKey: string) => Promise<TResult>, intentOf: (args: TArgs) => unknown) {
  const queryClient = useQueryClient();
  const [attempt] = useState(createAttemptKey);
  return useMutation({
    mutationFn: (args: TArgs) => write(args, attempt.keyFor(intentOf(args))),
    onSuccess: async () => {
      attempt.succeeded();
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
}

/** The main owner invites a partner's address (201 pending). */
export function useInviteOwner(profileId: string) {
  return useOwnersWrite((email: string, key) => api.inviteOwner(profileId, email, key), (email) => ({ profileId, email: email.trim().toLowerCase() }));
}

/** Cancels a pending invite or dismisses a declined or ended one: the same DELETE (`result` says which). */
export function useEndOwnerInvite(profileId: string) {
  return useOwnersWrite((inviteId: string, key) => api.endOwnerInvite(profileId, inviteId, key), (inviteId) => ({ profileId, inviteId }));
}

/** MUT-834 (Q2 = B): ask a co-owner to take the profile over. */
export function useRequestHandover(profileId: string) {
  return useOwnersWrite((toUserId: string, key) => api.requestHandover(profileId, toUserId, key), (toUserId) => ({ profileId, toUserId }));
}

export function useCancelHandover(profileId: string) {
  return useOwnersWrite((_: void, key) => api.cancelHandover(profileId, key), () => ({ profileId, cancel: true }));
}

/** The co-owner asked answers: Take over or Decline. */
export function useAnswerHandover() {
  return useOwnersWrite(({ inviteId, answer }: { inviteId: string; answer: 'accept' | 'decline' }, key) => api.answerHandover(inviteId, answer, key), (args) => args);
}
