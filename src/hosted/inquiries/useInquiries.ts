import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/client';
import { trackPortal, type DocumentInquiryEvent } from '../analytics/portalAnalytics';
import { CONVERSATIONS_KEY, CONVERSATION_POLL_MS, useConversationsOn } from '../conversations/useConversations';
import { ME_KEY, profileKey, useMeOrNull } from '../session/me';
import { inquiriesApi } from './inquiriesApi';
import type { InquirySubject, InquiryThread } from './inquiryRules';

export type InquirySide = 'client' | 'accountant';
export type InquiryPlace = 'record' | 'gallery' | 'books_check' | 'list' | 'mail';

export const trackInquiry = (event: DocumentInquiryEvent, properties: Record<string, string | boolean>): void => void trackPortal(event, properties);

/** DOCUMENT_INQUIRIES: named in `/v1/me` only while it is on; off, nothing here fetches or shows. */
export function useInquiriesOn(): boolean {
  const me = useMeOrNull();
  const conversations = useConversationsOn();
  return conversations && !!me && (me.user.features as readonly string[]).includes('document_inquiries');
}

export const recordInquiriesKey = (side: InquirySide, profileId: string, subject: InquirySubject) => [...CONVERSATIONS_KEY, 'record', side, profileId, subject.type, subject.id] as const;

/** One record's questions, newest first; asked again while the record is open, as a conversation is. */
export function useRecordInquiries(side: InquirySide, profileId: string, subject: InquirySubject | null) {
  const on = useInquiriesOn();
  return useQuery({
    queryKey: recordInquiriesKey(side, profileId, subject ?? { type: 'expense', id: '' }),
    enabled: on && subject !== null,
    retry: false,
    refetchInterval: CONVERSATION_POLL_MS,
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }): Promise<InquiryThread[]> => {
      try {
        return (await (side === 'client' ? inquiriesApi.forOwner : inquiriesApi.forAccountant)(profileId, subject!, signal)).inquiries;
      } catch (error) {
        // Off the accountant side, or a record of another profile: there is nothing to show here.
        if (error instanceof ApiError && error.status === 404) return [];
        throw error;
      }
    },
  });
}

/** After an ask, an answer or a close: the question, both lists, the unread marks and the profile's rows read again. */
export function useInquiryChanged(profileId: string) {
  const queryClient = useQueryClient();
  return (receiptFiled = false) => {
    void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
    // The rows carry `openInquiry`; a filed receipt changes the expense and the receipts library too.
    void queryClient.invalidateQueries({ queryKey: profileKey(profileId), refetchType: receiptFiled ? 'all' : 'active' });
  };
}
