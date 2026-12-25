import type { NotificationKind } from '../notifications/notificationRules';
import { trackPortal } from './portalAnalytics';

/**
 * MUT-2084 (contract 2.172.0, epic MUT-2041): the Notifications list opened from the portal header's bell, and a row
 * of it opened. Never a row's text, a name or an id.
 */
export const trackBellOpened = (unread: boolean) => void trackPortal('bell_opened', { unread, opened_from: 'portal_header' });
export const trackBellItemOpened = (kind: NotificationKind) => void trackPortal('bell_item_opened', { kind });

/** MUT-2619: "Mark all read" pressed. */
export const trackBellMarkedAllRead = () => void trackPortal('bell_marked_all_read', {});
