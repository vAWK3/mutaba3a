import { MessagesIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import type { OpenInquiry } from './inquiryRules';
import type { InquirySide } from './useInquiries';
import './inquiries.css';

/** The row's one icon, only on the side that has to act: the owner while it is open, the accountant once it is answered. */
export function QuestionMark({ inquiry, side }: { inquiry: OpenInquiry | undefined; side: InquirySide }) {
  const t = useT();
  if (inquiry?.state !== (side === 'client' ? 'open' : 'answered')) return null;
  const label = t(side === 'client' ? 'hosted.inquiry.asksYou' : 'hosted.inquiry.replied');
  return (
    <span className="hp-inquiry-mark" role="img" aria-label={label} title={label} data-testid="inquiry-mark">
      <MessagesIcon size={16} aria-hidden="true" />
    </span>
  );
}
