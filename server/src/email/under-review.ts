import type { UserRecord } from '../repositories/ports.js';
import type { Logger } from '../logger.js';
import type { Mailer } from './ports.js';
import type { ReviewDigest } from './review-digest.js';

/**
 * MUT-367 (D13, D14): what follows an account that opens PENDING_REVIEW, from a sign-up link or a Barmajiyat account
 * (MUT-1753): the person's "we're reviewing" mail, then the operator's digest. After the commit, and never able to
 * change the answer.
 */
export async function announcePendingSignup(deps: { mailer: Mailer; logger: Logger; reviewDigest: ReviewDigest }, user: Pick<UserRecord, 'id' | 'email' | 'locale'>): Promise<void> {
  const { mailer, logger, reviewDigest } = deps;
  try {
    const sent = await mailer.send({ to: user.email, template: 'account-under-review', locale: user.locale, vars: {}, idempotencyKey: `account-under-review:${user.id}` });
    if (sent.status !== 'sent') logger.info({ template: 'account-under-review', outcome: sent.status }, 'review mail not sent');
  } catch (err) {
    logger.error({ err, template: 'account-under-review' }, 'review mail failed');
  }
  // Not awaited: the person's answer never waits on the operator's mail; the hourly sweep catches a send this loses.
  void reviewDigest.announce();
}
