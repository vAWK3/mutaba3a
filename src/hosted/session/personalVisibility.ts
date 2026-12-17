import { useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useT } from '../../lib/i18n/core';
import { trackPersonalHidden, trackPersonalShown } from '../analytics/portalAnalytics';
import { ApiError, api, type HostedProfile, type Me } from '../api/client';
import { useToast } from '../components/Toast';
import { ME_KEY, useMe } from './me';
import { useIsLocalMode } from './mode';

/**
 * MUT-2125 (epic MUT-2120, ADR-638): Hide Personal and Show Personal. The server stores `user.personalHidden`
 * (`PATCH /v1/me`); `/v1/me` keeps listing a hidden Personal so Show Personal can offer it. Hiding needs another profile
 * the person owns (409 NO_OTHER_PROFILE otherwise), so the control is absent without one and a stale client that still
 * hits the refusal reloads `/v1/me` and says the save failed.
 */
const isOwnedBusiness = (p: Pick<HostedProfile, 'owned' | 'isPersonalDefault' | 'type'>) => p.owned === true && !p.isPersonalDefault && p.type !== 'PERSONAL';

/** The first profile the person owns that is not Personal: where hiding Personal moves to. */
export function firstOwnedBusiness<P extends Pick<HostedProfile, 'owned' | 'isPersonalDefault' | 'type'>>(profiles: readonly P[]): P | undefined {
  return profiles.find(isOwnedBusiness);
}

/** The Hide control exists only while Personal is shown and another owned profile remains. Never signed out (no account). */
export function canHidePersonal(me: Pick<Me, 'profiles'> & { user: Pick<Me['user'], 'personalHidden'> }, local: boolean): boolean {
  if (local || me.user.personalHidden === true) return false;
  return me.profiles.some((p) => p.isPersonalDefault) && firstOwnedBusiness(me.profiles) !== undefined;
}

export function usePersonalVisibility() {
  const t = useT();
  const me = useMe();
  const local = useIsLocalMode();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const showToast = useToast();

  const store = useCallback(
    (answer: { defaultProfileId: string | null; personalHidden: boolean }) =>
      queryClient.setQueryData<Me>(ME_KEY, (current) => (current ? { ...current, user: { ...current.user, defaultProfileId: answer.defaultProfileId, personalHidden: answer.personalHidden } } : current)),
    [queryClient],
  );

  const show = useMutation({
    mutationFn: () => api.updateProfilePreferences({ personalHidden: false }),
    onSuccess: (answer) => {
      store(answer);
      trackPersonalShown();
    },
  });

  const hide = useMutation({
    mutationFn: () => api.updateProfilePreferences({ personalHidden: true }),
    onSuccess: (answer) => {
      store(answer);
      trackPersonalHidden();
      showToast(t('hosted.personalVisibility.hidden'), { tone: 'info', motion: 'undo', action: { label: t('hosted.personalVisibility.undo'), onAction: () => show.mutate() } });
      const business = firstOwnedBusiness(me.profiles);
      if (business) void navigate({ to: `/p/${business.id}` });
    },
    onError: (error) => {
      // A stale client: the server says Personal is the only profile owned. Reload what it has so the control goes.
      if (error instanceof ApiError && error.status === 409) void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });

  return {
    canHide: canHidePersonal(me, local),
    hidden: me.user.personalHidden === true,
    hide,
    show,
  };
}
