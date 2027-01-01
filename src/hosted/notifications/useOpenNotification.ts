import { useNavigate } from '@tanstack/react-router';
import { trackBellItemOpened } from '../analytics/bellAnalytics';
import { rememberAskedFrom } from '../data/askedDoor';
import { useWaitingOn } from '../data/waitingQueries';
import { useAccountDrawers } from '../shell/AccountDrawers';
import { useMarkNotificationRead } from './notificationQueries';
import { destinationOf, type NotificationItem } from './notificationRules';

/** Opens a row where it leads and marks it read: from the bell, and from News (MUT-2542). */
export function useOpenNotification(): (item: NotificationItem) => void {
  const mark = useMarkNotificationRead();
  const navigate = useNavigate();
  const drawers = useAccountDrawers();
  const waiting = useWaitingOn();
  return (item) => {
    trackBellItemOpened(item.kind);
    if (!item.read) mark.mutate(item.id);
    if (item.target.type === 'document_request' && item.target.requestId) rememberAskedFrom(item.target.requestId, 'bell');
    const destination = destinationOf(item, waiting);
    if (!destination) return;
    if (destination.kind === 'request') drawers.openRequest(destination.requestId);
    else void navigate({ to: destination.to, search: destination.search } as never);
  };
}
