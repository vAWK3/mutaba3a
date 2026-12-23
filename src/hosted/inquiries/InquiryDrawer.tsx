import { Navigate, useLocation } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { useLanguage } from '../../lib/i18n/core';
import { ApiError } from '../api/client';
import { conversationsApi } from '../conversations/conversationsApi';
import { Drawer } from '../components/Drawer';
import { Empty, Skeleton, Unreachable } from '../components/QueryView';
import { formatDay } from '../format/dates';
import { useConversationInbox } from '../conversations/useConversations';
import { bookRecordOf, ownerRecordOf, type Inquiry } from './inquiryRules';
import { RecordQuestionSection } from './RecordQuestionSection';
import { useInquiriesOn, type InquirySide } from './useInquiries';

/**
 * `?inquiry=<threadId>`, the address in a question's mail and in the lists: it goes on to the record with the question on it.
 * A record that was deleted, or one with no pane of its own, opens here: the label it was asked with and the question.
 */
export function InquiryDrawer({ side, profileId, threadId, onClose }: { side: InquirySide; profileId: string; threadId: string; onClose: () => void }) {
  const { t, language } = useLanguage();
  const on = useInquiriesOn();
  const mine = useQuery({ queryKey: ['conversations', 'inquiry', threadId], enabled: on && side === 'client', retry: false, queryFn: async ({ signal }) => (await conversationsApi.get(threadId, signal)).inquiry ?? null });
  const inbox = useConversationInbox(on && side === 'accountant');
  const listed = inbox.data?.pages.flatMap((page) => page.threads).find((item) => item.id === threadId)?.inquiry ?? null;
  const inquiry: Inquiry | null = side === 'client' ? (mine.data ?? null) : listed;
  const query = side === 'client' ? mine : inbox;
  const title = t(side === 'client' ? 'hosted.inquiry.fromAccountant' : 'hosted.inquiry.toClient');
  if (!on) return null;
  if (!inquiry) {
    const gone = query.isSuccess || (query.error instanceof ApiError && query.error.status === 404);
    return (
      <Drawer title={title} onClose={onClose} closeLabel={t('common.close')}>
        {gone ? <Empty title={t('hosted.conv.ended')} /> : query.isError ? <Unreachable onRetry={() => void query.refetch()} /> : <Skeleton rows={3} />}
      </Drawer>
    );
  }
  const { subject } = inquiry;
  const record = subject.exists ? (side === 'client' ? ownerRecordOf : bookRecordOf)(profileId, subject) : null;
  if (record) return <Navigate to={record.to} search={record.search as never} replace />;
  const kind = subject.kind === 'expense' || subject.kind === 'income' ? t(`hosted.inquiry.kind.${subject.kind}`) : `${t(`hosted.issue.types.${subject.kind}`)} ${subject.number ?? ''}`.trim();
  return (
    <Drawer title={title} onClose={onClose} closeLabel={t('common.close')}>
      <p className="hp-receipt-pane-line" data-testid="inquiry-record">
        {[kind, subject.party, formatDay(subject.date, language), subject.exists ? null : t('hosted.inquiry.deleted')].filter(Boolean).map((part, i) => (
          <span key={i}>
            {i > 0 && ' · '}
            <bdi dir="auto">{part}</bdi>
          </span>
        ))}
      </p>
      <RecordQuestionSection side={side} profileId={profileId} subject={{ type: subject.type, id: subject.id }} facts={{ expense: subject.type === 'expense', hasFile: false }} place="mail" />
    </Drawer>
  );
}

/** The side and the profile are the address's own: `/p/<profile>` is the owner's, `/client-books/<profile>` the accountant's. */
export function InquiryByAddress({ threadId, onClose }: { threadId: string; onClose: () => void }) {
  const at = useLocation({ select: (location) => /^\/(p|client-books)\/([\w-]+)/.exec(location.pathname) });
  if (!at) return null;
  return <InquiryDrawer key={threadId} side={at[1] === 'p' ? 'client' : 'accountant'} profileId={at[2]!} threadId={threadId} onClose={onClose} />;
}
