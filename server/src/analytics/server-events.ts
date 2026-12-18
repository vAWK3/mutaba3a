import type { Logger } from '../logger.js';
import { POSTHOG_CAPTURE_URL } from '../receipts/ai/posthog-events.js';

/**
 * MUT-2006 (epic MUT-2005): the API's own events under `serverEvents` in docs/analytics/events.json, for what the apps
 * cannot see themselves. One sink, three forms: logged by default, PostHog behind the server telemetry gate (index.ts,
 * ADR-236), and a memory one for tests. No person profile; callers pass only the contract's properties (buckets and
 * flags, never a name, a phone, an amount or a date).
 */
export type ServerEventProperties = Record<string, string | number | boolean>;

export interface ServerEvents {
  emit(name: string, properties: ServerEventProperties): void;
}

export function loggedServerEvents(logger: Pick<Logger, 'info'>): ServerEvents {
  return { emit: (name, properties) => logger.info({ event: name, ...properties }, name) };
}

export interface PostHogServerEventsOptions {
  key: string;
  environment: string;
  fetchImpl?: typeof fetch;
  warn: (message: string) => void;
}

export function posthogServerEvents(options: PostHogServerEventsOptions): ServerEvents {
  const doFetch = options.fetchImpl ?? fetch;
  return {
    emit(name, properties) {
      const body = JSON.stringify({ api_key: options.key, event: name, distinct_id: 'mtb3a-api', properties: { ...properties, environment: options.environment, $process_person_profile: false } });
      void doFetch(POSTHOG_CAPTURE_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
        .then((res) => {
          if (!res.ok) options.warn(`${name}: PostHog answered ${res.status}`);
        })
        .catch(() => options.warn(`${name}: PostHog could not be reached`));
    },
  };
}

/** For tests: every event, in order. */
export function memoryServerEvents(): ServerEvents & { events: Array<{ name: string; properties: ServerEventProperties }> } {
  const events: Array<{ name: string; properties: ServerEventProperties }> = [];
  return { events, emit: (name, properties) => events.push({ name, properties }) };
}
