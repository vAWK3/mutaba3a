import { useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useT } from '../../lib/i18n/core';
import type { HostedProfile, Me } from '../api/client';
import { useToast } from '../components/Toast';
import { withProfileLeft } from '../data/profileQueries';
import { useLostAccess } from './lostAccess';
import { ME_KEY, profileKey, useMe } from './me';
import { useShownName } from '../data/businessName';

/**
 * After leaving a profile (Owners' Leave) there is nothing of it to show: back to the person's Personal profile first,
 * then the profile is forgotten (nothing renders "isn't available" in between), with the toast (MUT-373 DR4).
 */
export function useLeftProfile() {
  const bizName = useShownName();
  const t = useT();
  const me = useMe();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const showToast = useToast();
  const forgetOpen = useLostAccess((s) => s.forget);
  return async (left: HostedProfile) => {
    forgetOpen(left.id);
    const personal = me.profiles.find((profile) => profile.isPersonalDefault) ?? me.profiles.find((profile) => profile.id !== left.id);
    await navigate({ to: personal ? `/p/${personal.id}` : '/' });
    queryClient.setQueryData<Me>(ME_KEY, (current) => withProfileLeft(current, left.id));
    queryClient.removeQueries({ queryKey: profileKey(left.id) });
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
    showToast(t('hosted.profiles.owners.left', { profile: bizName(left) }), { tone: 'info' });
  };
}
