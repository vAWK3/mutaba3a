import { useT } from '../../lib/i18n/core';
import type { HostedProfile } from '../api/client';
import { RowButton, RowGroup } from '../components/YouRows';
import { doorTarget } from './conversationRules';
import { useConversationDrawers } from './useConversationDrawers';
import { useProfileConversations } from './useConversations';

/**
 * MUT-1712 (alternative A, the second door): «المحادثة» at the top of a profile's Accountant section, where the profile
 * has a conversation. Opens the one conversation, or the list when there are 2+.
 */
export function ProfileConversationRow({ profile }: { profile: HostedProfile }) {
  const t = useT();
  const drawers = useConversationDrawers();
  const threads = useProfileConversations(profile.id).data?.threads ?? [];
  const door = doorTarget(threads);
  if (door.kind === 'none') return null;
  return (
    <RowGroup>
      <RowButton label={t('hosted.conv.open')} onClick={() => (door.kind === 'thread' ? drawers.openThread(door.id, 'list') : drawers.openList(profile.id))} />
    </RowGroup>
  );
}
