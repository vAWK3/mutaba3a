import type { Logger } from '../../logger.js';
import { POSTHOG_CAPTURE_URL } from '../../receipts/ai/posthog-events.js';
import type { CarryOverPart } from './types.js';

/**
 * MUT-1902 (docs/analytics/events.json `serverEvents`; ux.md §8.1): the employee's Form 101 events, sent by the API
 * because the employee's page sends nothing (the `/u` precedent, ADR-396). Only the tax year, whether the draft came by
 * carry-over, and the part: never a name, an ID, a profile or any field of the form. Logged by default; the PostHog
 * sink plugs in behind the server telemetry gate (index.ts), like `trial_started`.
 */
export type Form101EventName = 'form101_started' | 'form101_part_confirmed' | 'form101_sent' | 'form101_signin_locked' | 'form101_pdf_downloaded' | 'form101_accepted' | 'form101_rejected';

export interface Form101EventProperties {
  taxYear: number;
  carryOver?: boolean;
  part?: CarryOverPart;
  /** MUT-1903: how the employer signed (form101_accepted). */
  method?: 'upload' | 'in_app';
}

export interface Form101Events {
  emit(name: Form101EventName, properties: Form101EventProperties): void;
}

const PART_NAME: Readonly<Record<CarryOverPart, string>> = { B: 'employee', C: 'children', F: 'spouse' };

/** Only the contract's properties leave (snake_case, events.json 2.142.0), whatever a caller passes. */
function contractProperties(p: Form101EventProperties): Record<string, unknown> {
  return { tax_year: p.taxYear, ...(p.carryOver === undefined ? {} : { carry_over: p.carryOver }), ...(p.part === undefined ? {} : { part: PART_NAME[p.part] }), ...(p.method === undefined ? {} : { method: p.method }) };
}

export function loggedForm101Events(logger: Pick<Logger, 'info'>): Form101Events {
  return { emit: (name, properties) => logger.info({ event: name, ...contractProperties(properties) }, name) };
}

export interface PostHogForm101Options {
  key: string;
  environment: string;
  fetchImpl?: typeof fetch;
  warn: (message: string) => void;
}

/** No person profile; fire and forget (a failure is a warning, never an error for the employee). */
export function posthogForm101Events(options: PostHogForm101Options): Form101Events {
  const doFetch = options.fetchImpl ?? fetch;
  return {
    emit(name, properties) {
      const body = JSON.stringify({ api_key: options.key, event: name, distinct_id: 'mtb3a-api', properties: { ...contractProperties(properties), environment: options.environment, $process_person_profile: false } });
      void doFetch(POSTHOG_CAPTURE_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
        .then((res) => {
          if (!res.ok) options.warn(`${name}: PostHog answered ${res.status}`);
        })
        .catch(() => options.warn(`${name}: PostHog could not be reached`));
    },
  };
}

/** For tests: every event, in order. */
export function memoryForm101Events(): Form101Events & { events: Array<{ name: Form101EventName; properties: Record<string, unknown> }> } {
  const events: Array<{ name: Form101EventName; properties: Record<string, unknown> }> = [];
  return { events, emit: (name, properties) => events.push({ name, properties: contractProperties(properties) }) };
}
