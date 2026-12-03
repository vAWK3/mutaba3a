import type { Context } from 'hono';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp } from '../auth/sessions.js';
import { todayIn } from '../dates.js';
import type { CalendarDay } from '../email/ports.js';
import { ApiError } from '../errors.js';
import type { RateLimiter } from '../rate-limit.js';

/**
 * What the public invite routes share (MUT-559's accountant invite, MUT-1098's owner invite): one guard and one date.
 *
 * The guard: same origin only (the portal is the one browser caller), then the client address's budget under the
 * route's own limiter key. `nativeToo` (routes that only read, or that a link's owner may answer from the phone): a
 * request carrying no browser fetch metadata (no Sec-Fetch-Site, no Origin) and no cookie is the phone app opening an
 * invite link, and passes too. A browser on another site, or anything with a cookie, still needs the portal's origin.
 */
export async function publicInviteGuard(
  c: Context<AppEnv>,
  options: { settings: SessionSettings; ipLimiter: RateLimiter; keyPrefix: string; nativeToo?: boolean },
): Promise<Date> {
  const native = (options.nativeToo ?? false) && !c.req.header('sec-fetch-site') && !c.req.header('origin') && !c.req.header('cookie');
  if (!native && !isSamePortalOrigin(c.req, options.settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Open the invite from the MTB3A portal itself');
  const now = c.get('now')();
  const ip = await options.ipLimiter.check(`${options.keyPrefix}:${requestClientIp((name) => c.req.header(name), options.settings)}`, now);
  if (!ip.allowed) {
    c.header('Retry-After', String(ip.retryAfterSeconds));
    throw new ApiError('RATE_LIMITED', 'Too many attempts; try again in a few minutes', { retryAfterSeconds: ip.retryAfterSeconds });
  }
  return now;
}

/** The calendar day an instant falls on in the profile's zone (UTC if the zone is unknown): an invite's last day. */
export function calendarDayOf(instant: Date, timeZone: string): CalendarDay {
  let iso: string;
  try {
    iso = todayIn(timeZone, instant);
  } catch {
    iso = todayIn('UTC', instant);
  }
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  return { year, month, day };
}
