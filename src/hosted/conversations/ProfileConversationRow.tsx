import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { RowButton, RowGroup } from '../components/YouRows';
import { doorTarget } from './conversationRules';
import { useConversationDrawers } from './useConversationDrawers';
import { useProfileConversations, useStartConversation } from './useConversations';

/**
 * MUT-1712 (alternative A, the second door): «المحادثة» at the top of a profile's Accountant section, where the profile
 * has a conversation, or (MUT-1732) an active accountant to start one with. Opens the one conversation (started empty
 * when there is none yet), or the list when there are 2+.
 */
export function ProfileConversationRow({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const drawers = useConversationDrawers();
  const listed = useProfileConversations(profile.id).data;
  const door = doorTarget((listed?.threads ?? []).filter((thread) => !thread.inquiry), listed?.startable ?? []);
  const start = useStartConversation();
  if (door.kind === 'none') return null;
  const open = () => {
    if (door.kind === 'thread') drawers.openThread(door.id, 'list');
    else if (door.kind === 'start') start.mutate({ profileId: profile.id, grantId: door.grantId, place: 'profile' });
    else drawers.openList(profile.id);
  };
  return (
    <RowGroup>
      <RowButton label={t('hosted.conv.open')} onClick={open} />
    </RowGroup>
  );
}
