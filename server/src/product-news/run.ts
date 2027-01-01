import type { ServerEvents } from '../analytics/server-events.js';
import { recordProductNewsSent } from '../moments/ledger.js';
import { mailSendId, portalPathOf, taggedLink } from '../email/mail-links.js';
import { recordMailSend } from '../email/mail-measurement.js';
import { newsLocaleOf, newsVarsFor, parseNewsMonth } from '../email/product-news.js';
import { mailOffToken } from '../email/mail-off-token.js';
import type { Mailer, SendResult } from '../email/ports.js';
import { unsubscribeHeaders } from '../email/unsubscribe.js';
import type { Logger } from '../logger.js';
import type { LedgerStore, ProductNewsIssueRecord } from '../repositories/ports.js';
import { isReviewerEmail } from '../reviewers.js';

/**
 * MUT-1233 (epic MUT-1222): one month's product-news send. Operator-triggered (Operator › Product news, or the job route); no
 * Cloud Scheduler. It sends nothing unless every one of these holds, and says which did not:
 *
 *   `flag-off`            PRODUCT_NEWS_MAIL is false (the default, until MUT-1234's privacy text is approved)
 *   `no-issue`            no draft for the month
 *   `not-approved`        the month's draft is still a DRAFT: Basel's approval comes first
 *   `already-sent`        the month's issue is SENT: a second Send is a no-op
 *
 * Otherwise it mails every ACTIVE account that did not turn "Product news" off, never-opened ones included, 200 people at a
 * time through the mailer (its send log, suppression list, per-recipient and global caps; the key `product-news:<month>:<user>`
 * means nobody gets a month twice, even after a stopped run), with the one-click List-Unsubscribe headers. Each delivery writes
 * one `sent` ledger row, channel `email`, for the record only: email spends nothing from the moments budget. The issue becomes
 * SENT (with `sentAt` and the count) only when everyone was reached; a run that ran out of time, hit the day's mail cap, left someone at their own
 * per-recipient cap or had a failure answers `incomplete` and the next Send continues. Counts only: no address in the result or the logs.
 */
export type ProductNewsSkip = 'flag-off' | 'no-issue' | 'not-approved' | 'already-sent' | 'mailer-off' | 'bad-month';

export interface ProductNewsRunSummary {
  enabled: boolean;
  month: string;
  /** `sent`: everyone reached and the issue is SENT; `incomplete`: some left, run again; `skipped`: nothing sent, see `reason`. */
  status: 'sent' | 'incomplete' | 'skipped';
  reason: ProductNewsSkip | null;
  recipients: number;
  sent: number;
  duplicate: number;
  optedOut: number;
  suppressed: number;
  capped: number;
  failed: number;
}

export interface ProductNewsRunOptions {
  store: LedgerStore;
  mailer: Mailer;
  logger: Pick<Logger, 'info' | 'warn'>;
  now: Date;
  month: string;
  /** PRODUCT_NEWS_MAIL. */
  enabled: boolean;
  /** PRODUCT_NEWS_HEBREW: a Hebrew reader gets the Hebrew text only while this is on (and the issue has one), else English. */
  hebrew: boolean;
  /** The portal's origin: the mail-off page and the one-click URL. */
  origin: string;
  /** Signs the unsubscribe tokens (the session pepper). */
  pepper: string;
  /**
   * MUT-2052 (MAIL_LINK_TRACKING): the body's links to the portal are tagged and each mail sent is recorded, with its event
   * told here. Null = off: plain links, nothing recorded. Product news teaches no single feature, so it has no conversion.
   */
  tracking: ServerEvents | null;
  pageSize?: number;
  /** Stop starting new mails after this long, so a request never outlives its platform limit. */
  budgetMs?: number;
}

const PAGE = 200;
const BUDGET_MS = 240_000;
export const PRODUCT_NEWS_CLIENT_EVENT = (month: string, userId: string) => `news:${month}:${userId}`;

const empty = (month: string, enabled: boolean): ProductNewsRunSummary => ({ enabled, month, status: 'skipped', reason: null, recipients: 0, sent: 0, duplicate: 0, optedOut: 0, suppressed: 0, capped: 0, failed: 0 });
const skipped = (month: string, enabled: boolean, reason: ProductNewsSkip): ProductNewsRunSummary => ({ ...empty(month, enabled), reason });

export async function runProductNewsSend(options: ProductNewsRunOptions): Promise<ProductNewsRunSummary> {
  const { store, month, enabled } = options;
  if (!parseNewsMonth(month)) return skipped(month, enabled, 'bad-month');
  if (!enabled) return skipped(month, enabled, 'flag-off');
  const issue = await store.productNews.get(month);
  if (!issue) return skipped(month, enabled, 'no-issue');
  if (issue.status === 'SENT') return skipped(month, enabled, 'already-sent');
  if (issue.status !== 'APPROVED') return skipped(month, enabled, 'not-approved');
  if (options.mailer.kind === 'noop') return skipped(month, enabled, 'mailer-off');

  const summary: ProductNewsRunSummary = { ...empty(month, enabled), status: 'incomplete' };
  const startedAt = Date.now();
  const deadline = startedAt + (options.budgetMs ?? BUDGET_MS);
  let after: string | null = null;
  let stopped = false;
  for (;;) {
    const page = await store.productNews.recipientsPage({ after, limit: options.pageSize ?? PAGE });
    if (page.length === 0) break;
    after = page[page.length - 1]!.userId;
    const delivered: string[] = [];
    for (const person of page) {
      if (person.optedOut) {
        summary.optedOut++;
        continue;
      }
      if (Date.now() > deadline) {
        stopped = true;
        break;
      }
      const result = await sendOne(options, issue, person, startedAt);
      tally(summary, result);
      if (result.status === 'sent' || result.status === 'duplicate') delivered.push(person.userId);
      if (result.status === 'capped' && result.scope === 'global') {
        stopped = true;
        break;
      }
      if (result.status === 'disabled') {
        stopped = true;
        break;
      }
    }
    await recordProductNewsSent(store, delivered.map((userId) => ({ userId, month, at: options.now })), options.logger);
    if (stopped) break;
  }
  const reached = summary.sent + summary.duplicate;
  summary.recipients = reached;
  if (!stopped && summary.failed === 0 && summary.capped === 0) {
    await store.productNews.markSent(month, options.now, reached);
    summary.status = 'sent';
  }
  options.logger.info({ job: 'product-news-send', ...summary }, 'product news sent');
  return summary;
}

async function sendOne(options: ProductNewsRunOptions, issue: ProductNewsIssueRecord, person: { userId: string; email: string; locale: string }, startedAt: number): Promise<SendResult> {
  const locale = newsLocaleOf(person.locale, issue, options.hebrew);
  const origin = options.origin.replace(/\/+$/, '');
  const offLink = `${origin}/mail-off?mail=product-news#${mailOffToken(options.pepper, person.userId)}`;
  const { tracking } = options;
  const id = mailSendId('product-news', issue.month, person.userId);
  const tag = (href: string, link: number) => {
    const path = portalPathOf(origin, href);
    return path ? taggedLink(origin, options.pepper, id, link, path) : null;
  };
  const result = await options.mailer.send({
    to: person.email,
    template: 'product-news',
    locale,
    vars: newsVarsFor(issue, locale, offLink, tracking ? tag : undefined),
    idempotencyKey: `product-news:${issue.month}:${person.userId}`,
    headers: unsubscribeHeaders(origin, 'product-news', options.pepper, person.userId),
  });
  if (tracking && result.status === 'sent' && !isReviewerEmail(person.email)) {
    // When this mail left, not when the run began (it can take minutes): a scanner's click is told by the first minute.
    const at = new Date(options.now.getTime() + (Date.now() - startedAt));
    await recordMailSend({ store: options.store, events: tracking, logger: options.logger }, { id, userId: person.userId, mail: 'product-news', campaign: issue.month, locale, at });
  }
  return result;
}

function tally(summary: ProductNewsRunSummary, result: SendResult): void {
  switch (result.status) {
    case 'sent':
      summary.sent++;
      break;
    case 'duplicate':
      summary.duplicate++;
      break;
    case 'suppressed':
    case 'refused':
      summary.suppressed++;
      break;
    case 'capped':
      summary.capped++;
      break;
    case 'failed':
    case 'disabled':
      summary.failed++;
      break;
  }
}
