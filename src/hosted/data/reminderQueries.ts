import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Currency, type ReminderDraftRequest, type ReminderRecordRequest } from '../api/client';
import { profileKey } from '../session/me';
import { invalidateCollections } from './collectionQueries';
import type { MessageLanguage } from './reminderRules';

/**
 * MUT-2212 (epic MUT-2005, server MUT-2006): the portal's reminder hooks. A draft is a read through a POST (it may mint the
 * statement link), so it is a mutation the drawer fires on open and on a currency or language change. Recording a send
 * refetches what shows the mark: the Owed lists, the customers and the reminders list.
 */

export const remindersKey = (profileId: string, customerId: string) => profileKey(profileId, 'reminders', customerId);

export function useReminderDraft(profileId: string, customerId: string) {
  return useMutation({
    mutationFn: (body: { currency: Currency; language: MessageLanguage } & Pick<ReminderDraftRequest, 'stage' | 'sequenceId'>) => api.reminderDraft(profileId, customerId, body),
  });
}

/** What carries a "reminded" mark: every Owed read model and the customers (their `lastRemindedAt`). */
export function invalidateReminded(queryClient: ReturnType<typeof useQueryClient>, profileId: string, customerId: string) {
  void queryClient.invalidateQueries({ queryKey: remindersKey(profileId, customerId) });
  void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'receivables') });
  void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'directory', 'customers') });
  void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'customer', customerId) });
  // MUT-2324: a send moves the step on; a no-op while Collections is off (nothing is cached under these keys).
  invalidateCollections(queryClient, profileId, customerId);
}

export function useRecordReminder(profileId: string, customerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ReminderRecordRequest) => api.recordReminder(profileId, customerId, body),
    onSuccess: () => invalidateReminded(queryClient, profileId, customerId),
  });
}

/** Within ten seconds of the record (the toast's Undo): removes our record only; the message has already left. */
export function useUndoReminder(profileId: string, customerId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reminderId: string) => api.undoReminder(profileId, reminderId),
    onSuccess: () => invalidateReminded(queryClient, profileId, customerId),
  });
}

/** The customer page's reminders, newest first (collapsed there; read only once it is opened). */
export function useCustomerReminders(profileId: string, customerId: string, enabled: boolean) {
  return useQuery({
    queryKey: remindersKey(profileId, customerId),
    queryFn: ({ signal }) => api.customerReminders(profileId, customerId, signal),
    enabled,
  });
}
