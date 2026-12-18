import { PAY_DETAILS_WINDOW_DAYS } from './rules.js';

/**
 * MUT-2274: the public page's events. The page loads no PostHog and no replay; it posts to the API's beacon
 * (`POST /v1/statement-links/pay-event`), which emits `pay_page_opened` and `pay_method_used` as server events: no
 * person, no customer, no name, no amount, no date; buckets and flags only.
 */

/** `pay_page_opened` at most once per link in this window (per API instance: it is analytics, not a counter). */
export const PAY_PAGE_OPENED_THROTTLE_MS = 30 * 60 * 1000;
const THROTTLE_MAX_LINKS = 10_000;

/** A small, bounded memory of the links that already sent `pay_page_opened` lately. */
export function payPageOpenThrottle(windowMs = PAY_PAGE_OPENED_THROTTLE_MS, maxLinks = THROTTLE_MAX_LINKS) {
  const last = new Map<string, number>();
  return {
    /** True the first time in the window (and records it); false inside it. */
    first(linkId: string, now: Date): boolean {
      const at = now.getTime();
      const seen = last.get(linkId);
      if (seen !== undefined && at - seen < windowMs) return false;
      last.delete(linkId);
      last.set(linkId, at);
      // Oldest first (insertion order): drop beyond the cap.
      while (last.size > maxLinks) last.delete(last.keys().next().value as string);
      return true;
    },
  };
}
export type PayPageOpenThrottle = ReturnType<typeof payPageOpenThrottle>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days since the link's last send, bucketed; `unknown` for a link never sent with ways to pay. */
export function daysSinceSentBucket(payDetailsUntil: Date | null | undefined, now: Date): string {
  if (!payDetailsUntil) return 'unknown';
  const days = Math.floor((now.getTime() - (payDetailsUntil.getTime() - PAY_DETAILS_WINDOW_DAYS * DAY_MS)) / DAY_MS);
  if (days <= 1) return 'd0_1';
  if (days <= 7) return 'd2_7';
  if (days <= 30) return 'd8_30';
  if (days <= 60) return 'd31_60';
  return 'd60_plus';
}
