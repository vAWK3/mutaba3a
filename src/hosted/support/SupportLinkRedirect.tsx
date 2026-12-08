import { Navigate } from '@tanstack/react-router';
import { useMe } from '../session/me';
import { youPath } from '../shell/youRoutes';

/** MUT-1384 (AC15): `/support/<id>` → the first profile's Home with the thread open, or You › Help without a profile. */
export function SupportLinkRedirect({ threadId }: { threadId: string }) {
  const { profiles } = useMe();
  const to = profiles[0] ? `/p/${profiles[0].id}` : youPath(null, 'help');
  return <Navigate to={to} search={{ thread: threadId } as never} replace />;
}
