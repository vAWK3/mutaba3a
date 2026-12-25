import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { request, type Schemas } from '../api/client';
import { ME_KEY, useMeOrNull } from '../session/me';

/**
 * MUT-2084: the bell. The server answers 404 and sends no `notificationsUnread` while BUSINESS_HOME is off, so the bell
 * needs the `business_home` feature and a signed-in person.
 */
export const NOTIFICATIONS_KEY = ['notifications'] as const;

export function useBellOn(): boolean {
  const me = useMeOrNull();
  return !!me?.user.features.includes('business_home');
}

export function useUnreadDot(): boolean {
  const me = useMeOrNull();
  return useBellOn() && me?.notificationsUnread === true;
}

export function useNotifications(enabled: boolean) {
  return useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: ({ signal }) => request<Schemas['NotificationList']>('GET', '/v1/me/notifications', { signal }),
    enabled,
    retry: false,
    gcTime: 0,
  });
}

/** MUT-2619: "Mark all read". */
export function useMarkAllNotificationsRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => request<void>('POST', '/v1/me/notifications/read-all'),
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }), client.invalidateQueries({ queryKey: ME_KEY })]),
  });
}

/** An opened row is marked read; the list and `/v1/me` (the dot) are asked again. */
export function useMarkNotificationRead() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => request<void>('POST', `/v1/me/notifications/${encodeURIComponent(id)}/read`),
    onSettled: () => Promise.all([client.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }), client.invalidateQueries({ queryKey: ME_KEY })]),
  });
}
