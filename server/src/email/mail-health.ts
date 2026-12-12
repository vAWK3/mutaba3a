import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ACCOUNT_REFUSAL_PREFIX } from './key-digest.js';

/**
 * MUT-889 (TD-217): is the mailer able to deliver a recovery mail right now? `GET /v1/self-service` folds the answer into
 * `recovery`, so the sign-in page doesn't offer "Forgot your password?" while the mail can't go out. Read from the send log,
 * no new state:
 *
 *   capped    the rolling 24 h already holds as many sends as the daily cap, the limit even recovery mail (which may use
 *             the security reserve) meets. A refused claim writes no row, so the count is the signal.
 *   refused   at least 3 of the last 5 sends in the last 30 minutes were refused by the provider for our account or
 *             domain (401/403: suspended account, key revoked, domain not verified), and the newest one did not succeed.
 *
 * Healthy again when a later send succeeds, or when the 30 minutes pass. The answer is cached for 60 s in the process.
 */
export const MAIL_UNHEALTHY = 'mail unhealthy: recovery mail is withheld from sign-in';
export const MAIL_HEALTH_WINDOW_MS = 30 * 60_000;
export const MAIL_HEALTH_CACHE_MS = 60_000;
const SAMPLE = 5;
const REFUSALS = 3;
const DAY_MS = 24 * 3_600_000;

export type MailUnhealthyReason = 'capped' | 'refused';

export interface MailHealth {
  /** True when a recovery mail can go out. Never throws: an unreadable send log counts as healthy (the mailer answers for itself). */
  healthy(): Promise<boolean>;
}

export interface MailHealthOptions {
  store: Pick<LedgerStore, 'email'>;
  logger: Logger;
  now: () => Date;
  /** MAIL_DAILY_CAP. */
  dailyCap: number;
}

export function createMailHealth(options: MailHealthOptions): MailHealth {
  const { store, logger, now, dailyCap } = options;
  let cached: { at: number; healthy: boolean } | null = null;
  let loggedAt = Number.NEGATIVE_INFINITY;

  async function reasonNow(at: Date): Promise<MailUnhealthyReason | null> {
    const recent = await store.email.recentOutcomes(new Date(at.getTime() - MAIL_HEALTH_WINDOW_MS), SAMPLE);
    const settled = recent.filter((r) => r.status !== 'PENDING');
    const refused = settled.filter((r) => r.status === 'FAILED' && r.error?.startsWith(ACCOUNT_REFUSAL_PREFIX)).length;
    if (settled[0]?.status !== 'SENT' && refused >= REFUSALS) return 'refused';
    const inDay = await store.email.countDeliveries({ since: new Date(at.getTime() - DAY_MS), until: at });
    return inDay >= dailyCap ? 'capped' : null;
  }

  return {
    async healthy() {
      const at = now();
      if (cached && at.getTime() - cached.at < MAIL_HEALTH_CACHE_MS) return cached.healthy;
      let reason: MailUnhealthyReason | null = null;
      try {
        reason = await reasonNow(at);
      } catch (err) {
        logger.warn({ err }, 'mail health could not be read; recovery stays offered');
      }
      cached = { at: at.getTime(), healthy: reason === null };
      // Once per window, so the operator's alert channel sees it without a line per page load.
      if (reason && at.getTime() - loggedAt >= MAIL_HEALTH_WINDOW_MS) {
        loggedAt = at.getTime();
        logger.error({ reason }, MAIL_UNHEALTHY);
      }
      return reason === null;
    },
  };
}
