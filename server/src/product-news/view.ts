import { approvalProblems, newsVarsFor } from '../email/product-news.js';
import { renderMail } from '../email/templates/index.js';
import type { ProductNewsIssueRecord, UserLocale } from '../repositories/ports.js';

/**
 * MUT-1233: an issue as the operator console reads it: the stored text, what blocks Approve, and a preview per language: the
 * subject exactly as the mail will carry it («פרסומת:», the month, Levantine in Arabic), the headline and the paragraphs as text.
 */
const PREVIEW_LINK = 'https://app.example/mail-off?mail=product-news#preview';

export interface NewsPreview {
  subject: string;
  headline: string;
  paragraphs: string[];
}

export function previewOf(issue: Pick<ProductNewsIssueRecord, 'month' | 'subject' | 'body'>, locale: UserLocale): NewsPreview | null {
  if (issue.subject[locale].trim() === '' && issue.body[locale].trim() === '') return null;
  const vars = newsVarsFor(issue, locale, PREVIEW_LINK);
  const subject = renderMail('product-news', locale, vars).subject;
  const paragraphs = vars.paragraphs.map((parts) => parts.map((p) => (typeof p === 'string' ? p : p.ltr)).join(''));
  return { subject, headline: vars.headline ?? '', paragraphs };
}

export function issueView(issue: ProductNewsIssueRecord) {
  return {
    month: issue.month,
    status: issue.status,
    subject: issue.subject,
    body: issue.body,
    features: issue.features,
    approvedBy: issue.approvedBy,
    approvedAt: issue.approvedAt?.toISOString() ?? null,
    sentAt: issue.sentAt?.toISOString() ?? null,
    recipients: issue.recipients,
    updatedAt: issue.updatedAt.toISOString(),
    preview: { ar: previewOf(issue, 'ar'), en: previewOf(issue, 'en'), he: previewOf(issue, 'he') },
    problems: approvalProblems(issue),
  };
}
