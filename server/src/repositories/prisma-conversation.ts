import type { SupportThread } from '@prisma/client';
import type { ConversationKind, ConversationThreadRecord, InquiryLabel, InquiryReason } from '../support/records.js';
import type { UserLocale } from './ports.js';

/** MUT-1711: a conversation row as its record; shared by the thread and the accountant-message repositories. */
export const toConversation = (row: SupportThread): ConversationThreadRecord => ({
  id: row.id,
  kind: row.kind as ConversationKind,
  organizationId: row.organizationId!,
  counterpartyUserId: row.counterpartyUserId,
  subjectType: row.subjectType,
  subjectId: row.subjectId,
  parentThreadId: row.parentThreadId,
  closedAt: row.closedAt,
  closedByUserId: row.closedByUserId,
  reasons: row.reasons as InquiryReason[],
  subjectLabel: row.subjectLabel as unknown as InquiryLabel | null,
  locale: row.locale as UserLocale,
  channel: row.channel,
  lastMessageAt: row.lastMessageAt,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});
