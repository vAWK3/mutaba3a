import { doorTarget } from './conversationRules';
import { useConversationDrawers } from './useConversationDrawers';
import { useProfileConversations, useStartConversation, type StartPlace } from './useConversations';

/**
 * MUT-1712 (MUT-2617): a way into one profile's conversations, or null where it has none: the one conversation (started
 * empty when there is none yet), or the list when there are 2+. `null` for a profile asks nothing.
 */
export function useConversationDoor(profileId: string | null, place: Exclude<StartPlace, 'list' | 'chip'>): (() => void) | null {
  const drawers = useConversationDrawers();
  const listed = useProfileConversations(profileId).data;
  const start = useStartConversation();
  const door = doorTarget((listed?.threads ?? []).filter((thread) => !thread.inquiry), listed?.startable ?? []);
  if (profileId === null || door.kind === 'none') return null;
  return () => {
    if (door.kind === 'thread') drawers.openThread(door.id, place === 'topbar' ? 'topbar' : 'list');
    else if (door.kind === 'start') {
      if (!start.isPending) start.mutate({ profileId, grantId: door.grantId, place });
    } else drawers.openList(profileId);
  };
}
