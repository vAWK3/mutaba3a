import { Navigate } from '@tanstack/react-router';
import { useMe } from '../session/me';
import { useUnreadByProfile } from './useConversations';
import { visibleProfiles } from '../data/visibleProfiles';

/**
 * MUT-1712: with ACCOUNTANT_THREADS on, `/messages[/<id>]` (the old "From your accountant" page and the mail links from
 * before) lands on the conversation door: the profile with something unread, else the first, opening its conversation.
 */
export function ConversationsRedirect() {
  const me = useMe();
  const profiles = visibleProfiles(me, me.profiles);
  const unread = useUnreadByProfile();
  const target = profiles.find((p) => (unread.get(p.id) ?? 0) > 0) ?? profiles[0];
  if (!target) return <Navigate to="/" replace />;
  return <Navigate to={`/p/${target.id}`} search={{ talks: target.id } as never} replace />;
}
