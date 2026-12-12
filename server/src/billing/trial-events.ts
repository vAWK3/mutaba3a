import type { Logger } from '../logger.js';
import { POSTHOG_CAPTURE_URL } from '../receipts/ai/posthog-events.js';
import { TRIAL_DAYS } from './entitlement.js';

/**
 * MUT-1721 (ADR-512, B8): `trial_started`, one per new account whose 30-day Business trial begins (self-service
 * sign-up, device sign-up, a co-owner invite's sign-up). The plan and the length only: no address, name or id. The
 * default sink is a structured log line, as `receipt_ai_read`'s; a PostHog sink plugs in behind the server telemetry
 * gate (index.ts).
 */
export interface TrialStartedEvent {
  plan: 'business';
  days: number;
}

export interface TrialEvents {
  trialStarted(event: TrialStartedEvent): void;
}

/** The event for a trial that starts now, from the constant the entitlement uses. */
export function businessTrialStarted(): TrialStartedEvent {
  return { plan: 'business', days: TRIAL_DAYS };
}

export function loggedTrialEvents(logger: Logger): TrialEvents {
  return { trialStarted: (event) => logger.info({ event: 'trial_started', ...event }, 'trial_started') };
}

export interface PostHogTrialOptions {
  /** The Mutaba3a project key (`phc_…`, public). */
  key: string;
  /** `environment` on every event (ADR-236). */
  environment: string;
  fetchImpl?: typeof fetch;
  warn: (message: string) => void;
}

/** Sends `trial_started` to PostHog with no person profile. Fire and forget: a failure is a warning, never an error for the sign-up. */
export function posthogTrialEvents(options: PostHogTrialOptions): TrialEvents {
  const doFetch = options.fetchImpl ?? fetch;
  return {
    trialStarted(event: TrialStartedEvent): void {
      const body = JSON.stringify({
        api_key: options.key,
        event: 'trial_started',
        distinct_id: 'mtb3a-api',
        properties: { plan: event.plan, days: event.days, environment: options.environment, $process_person_profile: false },
      });
      void doFetch(POSTHOG_CAPTURE_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
        .then((res) => { if (!res.ok) options.warn(`trial_started: PostHog answered ${res.status}`); })
        .catch(() => options.warn('trial_started: PostHog could not be reached'));
    },
  };
}

/**
 * MUT-1356 (ADR-528): `card_trial_mail_sent`, one per card-trial mail the mailer sent (the three reminders and the mail
 * after the first charge). The stage and the mail's language only: no address, id or amount. Logged by default; the
 * PostHog sink plugs in behind the server telemetry gate (index.ts), like `trial_started`.
 */
export interface CardTrialMailSentEvent {
  /** `seven_days`, `three_days`, `last_day` or `charged` (card-trial-mail.ts CARD_TRIAL_EVENT_STAGE). */
  stage: string;
  locale: string;
}

export interface CardTrialMailEvents {
  cardTrialMailSent(event: CardTrialMailSentEvent): void;
}

export function loggedCardTrialMailEvents(logger: Logger): CardTrialMailEvents {
  return { cardTrialMailSent: (event) => logger.info({ event: 'card_trial_mail_sent', ...event }, 'card_trial_mail_sent') };
}

/** Sends `card_trial_mail_sent` to PostHog with no person profile. Fire and forget, like `trial_started`. */
export function posthogCardTrialMailEvents(options: PostHogTrialOptions): CardTrialMailEvents {
  const doFetch = options.fetchImpl ?? fetch;
  return {
    cardTrialMailSent(event: CardTrialMailSentEvent): void {
      const body = JSON.stringify({
        api_key: options.key,
        event: 'card_trial_mail_sent',
        distinct_id: 'mtb3a-api',
        properties: { stage: event.stage, locale: event.locale, environment: options.environment, $process_person_profile: false },
      });
      void doFetch(POSTHOG_CAPTURE_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
        .then((res) => { if (!res.ok) options.warn(`card_trial_mail_sent: PostHog answered ${res.status}`); })
        .catch(() => options.warn('card_trial_mail_sent: PostHog could not be reached'));
    },
  };
}
