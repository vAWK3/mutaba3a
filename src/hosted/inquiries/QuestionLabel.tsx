import { useLanguage } from '../../lib/i18n/core';
import { formatDay } from '../format/dates';
import type { Inquiry } from './inquiryRules';
import { QuestionMark } from './QuestionMark';
import type { InquirySide } from './useInquiries';

/** The record a question is about, under the name in Conversations and «من محاسبك»: kind · supplier or customer · date. */
export function QuestionLabel({ inquiry, side, threadId }: { inquiry: Inquiry; side: InquirySide; threadId: string }) {
  const { t, language } = useLanguage();
  const { subject, state } = inquiry;
  const kind = subject.kind === 'expense' || subject.kind === 'income' ? t(`hosted.inquiry.kind.${subject.kind}`) : `${t(`hosted.issue.types.${subject.kind}`)} ${subject.number ?? ''}`.trim();
  return (
    <span className="hp-inquiry-label" data-testid="question-label">
      {[kind, subject.party, formatDay(subject.date, language), subject.exists ? null : t('hosted.inquiry.deleted')].filter(Boolean).join(' · ')}
      <QuestionMark inquiry={state === 'closed' ? undefined : { threadId, state }} side={side} />
    </span>
  );
}
