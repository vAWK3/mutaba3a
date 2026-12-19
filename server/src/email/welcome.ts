import type { Logger } from '../logger.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import type { Mailer, SendResult, WelcomeTrial } from './ports.js';

/**
 * MUT-469 (ADR-527): the welcome, one per account, once. Sent when an account opens: after the first password of a
 * verified sign-up (`signup`) or when a review is approved (`approved`, with the Sign in button), in place of "your
 * password is set" and "your account is ready". Behind WELCOME_MAIL: off, the callers send what they sent before.
 *
 * The send-log key is `welcome:<userId>` for both entry points, so an approved person who later sets a first password
 * gets nothing more. A key already SENT, UNCERTAIN (it may have gone) or finally rejected is not claimed again.
 * MUT-2075: an account that starts on a card trial gets the same one welcome, with the plan and the trial's last day
 * (`trial`); the trial's start no longer sends a mail of its own. Reply-To is the support desk's address while the desk is on, so a reply opens a thread a person answers.
 * `welcome_mail_sent` is a structured log line like the issuing events (the API has no PostHog client): no address,
 * name or id.
 */
export type WelcomeVariant = 'signup' | 'approved';

export interface WelcomeStores {
  ios: string | null;
  android: string | null;
}

export interface WelcomeEvents {
  sent(event: { variant: WelcomeVariant; locale: UserLocale }): void;
}

export const loggedWelcomeEvents = (logger: Pick<Logger, 'info'>): WelcomeEvents => ({
  sent: (event) => logger.info({ event: 'welcome_mail_sent', ...event }, 'welcome_mail_sent'),
});

export interface WelcomeMailOptions {
  /** WELCOME_MAIL. */
  enabled: boolean;
  mailer: Mailer;
  /** The unguarded store: the send log. */
  store: Pick<LedgerStore, 'email'>;
  logger: Logger;
  /** Store listings from config/store-links.json (Terraform hands them to the API); null hides a badge. */
  stores: WelcomeStores;
  /** The support desk's address while the desk is on; null = the mailer's own Reply-To (MAIL_REPLY_TO). */
  replyTo: string | null;
  events: WelcomeEvents;
}

export interface WelcomeMail {
  readonly enabled: boolean;
  /**
   * `signInLink` is `<portal origin>/`; the step links hang off it. Never throws. `off`: the flag is off, nothing was
   * done and the caller sends its old mail; `already`: this account has had its welcome.
   */
  send(person: { id: string; email: string; locale: UserLocale }, variant: WelcomeVariant, signInLink: string, trial?: WelcomeTrial): Promise<SendResult['status'] | 'off' | 'already'>;
}

export const welcomeKeyOf = (userId: string): string => `welcome:${userId}`;

/** The portal's profile-free entry for each step, the same for every recipient (MUT-1806 lands them). */
export function welcomeStepLinks(portalOrigin: string): { client: string; income: string; owed: string } {
  const origin = portalOrigin.replace(/\/+$/, '');
  return { client: `${origin}/start/client?from=welcome`, income: `${origin}/start/income?from=welcome`, owed: `${origin}/start/owed?from=welcome` };
}

export function createWelcomeMail(options: WelcomeMailOptions): WelcomeMail {
  const { enabled, mailer, store, logger, stores, replyTo, events } = options;
  return {
    enabled,
    async send(person, variant, signInLink, trial) {
      if (!enabled) return 'off';
      const key = welcomeKeyOf(person.id);
      try {
        if ((await store.email.sentKeys([key])).has(key)) return 'already';
        const result = await mailer.send({
          to: person.email,
          template: 'welcome',
          locale: person.locale,
          vars: { variant, ...(variant === 'approved' ? { signInLink } : {}), steps: welcomeStepLinks(signInLink), stores, ...(trial ? { trial } : {}) },
          idempotencyKey: key,
          ...(replyTo ? { replyTo } : {}),
        });
        if (result.status === 'sent') events.sent({ variant, locale: person.locale });
        else logger.debug({ userId: person.id, outcome: result.status }, 'welcome mail not sent');
        return result.status;
      } catch (err) {
        logger.error({ err, userId: person.id }, 'welcome mail failed');
        return 'failed';
      }
    },
  };
}
