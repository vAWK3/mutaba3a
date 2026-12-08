import type { ReceiptAiEvents, ReceiptAiReadEvent } from './telemetry.js';

/** PostHog's EU ingestion endpoint (ADR-090: the Barmajiyat org is on the EU cloud). */
export const POSTHOG_CAPTURE_URL = 'https://eu.i.posthog.com/capture/';
const SERVER_DISTINCT_ID = 'mtb3a-api';

export interface PostHogReceiptAiOptions {
  /** The Mutaba3a project key (`phc_…`, public). */
  key: string;
  /** `environment` on every event (ADR-236). */
  environment: string;
  fetchImpl?: typeof fetch;
  warn: (message: string) => void;
}

/**
 * MUT-1018: sends `receipt_ai_read` to PostHog. Only the five counted fields and `environment` are copied from the
 * event, so no receipt text can ride along; no person profile is created. Fire and forget: a failure is a warning
 * with no body, never an error for the read.
 */
export function posthogReceiptAiEvents(options: PostHogReceiptAiOptions): ReceiptAiEvents {
  const doFetch = options.fetchImpl ?? fetch;
  return {
    receiptAiRead(event: ReceiptAiReadEvent): void {
      const body = JSON.stringify({
        api_key: options.key,
        event: 'receipt_ai_read',
        distinct_id: SERVER_DISTINCT_ID,
        properties: {
          outcome: event.outcome,
          reason: event.reason,
          model: event.model,
          filled_count: event.filled_count,
          recheck: event.recheck,
          environment: options.environment,
          $process_person_profile: false,
        },
      });
      void doFetch(POSTHOG_CAPTURE_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
        .then((res) => { if (!res.ok) options.warn(`receipt_ai_read: PostHog answered ${res.status}`); })
        .catch(() => options.warn('receipt_ai_read: PostHog could not be reached'));
    },
  };
}
