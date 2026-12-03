import type { Mailer } from '../email/ports.js';
import type { UserLocale } from '../repositories/ports.js';

/**
 * MUT-1002 (ADR-384): the check-in's mail channel, behind a port so the sweep doesn't depend on how a person turns the
 * mail off. MUT-615 (mail preferences and one-click unsubscribe) provides `DailyCheckinUnsubscribe`: the page link in
 * the mail's footer and the RFC 8058 List-Unsubscribe headers, for its `dailyCheckin` category. Until it is wired the
 * channel is unavailable: the sweep records MAIL_UNAVAILABLE and sends nothing (an opt-out mail never goes without
 * its unsubscribe).
 */
export interface DailyCheckinUnsubscribe {
  linksFor(userId: string): { offLink: string; headers: Record<string, string> };
}

export type CheckinMailOutcome = 'sent' | 'failed' | 'unavailable';

export interface DailyCheckinMail {
  readonly available: boolean;
  send(input: { userId: string; email: string; locale: UserLocale; localDate: string; variant: 1 | 2 | 3 }): Promise<CheckinMailOutcome>;
}

export const UNAVAILABLE_CHECKIN_MAIL: DailyCheckinMail = { available: false, send: async () => 'unavailable' };

/** The mailer-backed channel: one mail per person per local day (`checkin:<user>:<day>`), the portal's Capture as its button. */
export function mailerCheckinMail(deps: { mailer: Mailer; origin: string; unsubscribe: DailyCheckinUnsubscribe | null }): DailyCheckinMail {
  const { unsubscribe } = deps;
  if (!unsubscribe) return UNAVAILABLE_CHECKIN_MAIL;
  return {
    available: true,
    async send({ userId, email, locale, localDate, variant }) {
      const { offLink, headers } = unsubscribe.linksFor(userId);
      const outcome = await deps.mailer.send({
        to: email,
        template: 'daily-checkin',
        locale,
        vars: { variant, link: `${deps.origin.replace(/\/+$/, '')}/capture`, offLink },
        idempotencyKey: `checkin:${userId}:${localDate}`,
        headers,
      });
      return outcome.status === 'sent' || outcome.status === 'duplicate' ? 'sent' : 'failed';
    },
  };
}
