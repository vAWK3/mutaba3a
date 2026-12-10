import { SlidingWindowRateLimiter, type RateLimitDecision, type RateLimiter } from '../rate-limit.js';

/**
 * MUT-1511 (epic MUT-1238, security review H2): how much the desk takes in, so nobody can bury the queue, push-bomb the
 * operators or spend the mailer's daily cap. Numbers are config (SUPPORT_* in config.ts), these are the defaults:
 *
 *   - new threads per person: 5 an hour and 20 a day, by account (the app, the phone, and mail from a verified address
 *     that is an account) or by verified address (mail from one that isn't). Past it: 429 RATE_LIMITED with Retry-After
 *     in the app (the portal and the phone already say when to try again); mail is dropped and counted.
 *   - P1 alerts to the operators: 1 an hour per requester. Later P1 threads still open and sit at the top of the queue;
 *     only the extra mail and push are skipped.
 *   - mail per verified sender: 10 an hour (new threads and replies by mail).
 *   - mail whose sender is not verified: 30 an hour for the whole desk (each opens a "Sender not verified" thread, never
 *     acknowledged).
 *   - acknowledgements: 100 an hour for the whole desk, on top of 3 an hour per address (notify.ts).
 *
 * The limiters are in-memory per instance (rate-limit.ts), like every other limiter while production runs one instance.
 */
export interface SupportLimits {
  threadsPerPersonPerHour: number;
  threadsPerPersonPerDay: number;
  p1AlertsPerRequesterPerHour: number;
  mailPerSenderPerHour: number;
  unverifiedMailPerHour: number;
  acksPerHour: number;
}

export const DEFAULT_SUPPORT_LIMITS: Readonly<SupportLimits> = Object.freeze({
  threadsPerPersonPerHour: 5,
  threadsPerPersonPerDay: 20,
  p1AlertsPerRequesterPerHour: 1,
  mailPerSenderPerHour: 10,
  unverifiedMailPerHour: 30,
  acksPerHour: 100,
});

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export interface SupportLimiters {
  personHour: RateLimiter;
  personDay: RateLimiter;
  p1Alerts: RateLimiter;
  mailPerSender: RateLimiter;
  unverifiedMail: RateLimiter;
  acks: RateLimiter;
}

export function supportLimiters(limits: Partial<SupportLimits> = {}): SupportLimiters {
  const l = { ...DEFAULT_SUPPORT_LIMITS, ...limits };
  return {
    personHour: new SlidingWindowRateLimiter(l.threadsPerPersonPerHour, HOUR_MS),
    personDay: new SlidingWindowRateLimiter(l.threadsPerPersonPerDay, DAY_MS),
    p1Alerts: new SlidingWindowRateLimiter(l.p1AlertsPerRequesterPerHour, HOUR_MS),
    mailPerSender: new SlidingWindowRateLimiter(l.mailPerSenderPerHour, HOUR_MS),
    unverifiedMail: new SlidingWindowRateLimiter(l.unverifiedMailPerHour, HOUR_MS),
    acks: new SlidingWindowRateLimiter(l.acksPerHour, HOUR_MS),
  };
}

/** Who a thread is from, for the caps: the account, else the address. Never logged. */
export function requesterKeyOf(who: { userId: string | null; requesterEmail: string | null }): string | null {
  if (who.userId) return `account:${who.userId}`;
  return who.requesterEmail ? `email:${who.requesterEmail.trim().toLowerCase()}` : null;
}

/** May this person open one more thread now: the hour's cap, then the day's. */
export async function mayOpenThread(limiters: Pick<SupportLimiters, 'personHour' | 'personDay'>, key: string, now: Date): Promise<RateLimitDecision> {
  const hour = await limiters.personHour.check(`support-thread:${key}`, now);
  if (!hour.allowed) return hour;
  return limiters.personDay.check(`support-thread:${key}`, now);
}
