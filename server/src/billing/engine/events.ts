import { createHmac } from 'node:crypto';
import type { Logger } from '../../logger.js';
import type { EngineStore } from './store.js';

const BATCH = 100;
/** Longer than the billing service's cold start (6.8 s on 2026-12-26). */
const TIMEOUT_MS = 15_000;
/** No event is begun after this: a slow service must not hold the job to its 300 s limit. The next round goes on. */
const ROUND_MS = 60_000;
const LONGEST_WAIT_MS = 60 * 60_000;

export interface EventSenderOptions {
  store: Pick<EngineStore, 'unsentEvents' | 'eventSent' | 'eventFailed'>;
  /** The billing service's address, without a path. */
  url: string;
  secret: string;
  logger: Pick<Logger, 'warn'>;
  now?: () => Date;
  fetch?: typeof globalThis.fetch;
}

/**
 * Tells the billing service what changed: signed, and at least once with an id that repeats. An event says that
 * something changed and at which version, never what, so one that comes late or twice does no harm.
 */
export function eventSender(o: EventSenderOptions): () => Promise<{ sent: number; failed: number }> {
  const now = o.now ?? (() => new Date());
  const post = async (event: object): Promise<number> => {
    const body = JSON.stringify(event);
    const timestamp = String(Math.floor(now().getTime() / 1000));
    const signature = createHmac('sha256', o.secret).update(`${timestamp}.${body}`).digest('hex');
    try {
      const r = await (o.fetch ?? fetch)(new URL('/internal/engine-events', o.url), {
        method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'content-type': 'application/json', 'x-engine-timestamp': timestamp, 'x-engine-signature': signature },
      });
      return r.status;
    } catch {
      return 0;
    }
  };
  return async () => {
    let sent = 0, failed = 0;
    const started = now().getTime();
    for (const { tries, ...event } of await o.store.unsentEvents(now(), BATCH)) {
      if (now().getTime() - started >= ROUND_MS) break;
      const status = await post(event);
      if (status >= 200 && status < 300) {
        await o.store.eventSent(event.id, now());
        sent++;
        continue;
      }
      failed++;
      await o.store.eventFailed(event.id, new Date(now().getTime() + Math.min(60_000 * 2 ** tries, LONGEST_WAIT_MS)));
      o.logger.warn({ eventId: event.id, orgId: event.orgId, status, tries: tries + 1 }, 'billing engine: an event was not taken; it is sent again');
      // The service itself is down: the rest wait for the next round and not for one timeout each.
      if (status === 0 || status >= 500) break;
    }
    return { sent, failed };
  };
}
