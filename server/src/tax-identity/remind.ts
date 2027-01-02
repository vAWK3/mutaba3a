import { mailOffToken } from '../email/mail-off-token.js';
import type { Mailer, TaxIdentityMailField } from '../email/ports.js';
import { mailWanted, unsubscribeHeaders } from '../email/unsubscribe.js';
import type { Logger } from '../logger.js';
import type { PushService } from '../push/service.js';
import type { LedgerStore, Organization, UserRecord } from '../repositories/ports.js';
import { businessName } from '../business-brand/names.js';

/** MUT-1853 (Q4): at most one reminder per profile in this window. */
export const OWNER_REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface TaxDetailsReminderDeps {
  store: LedgerStore;
  mailer: Mailer;
  push: PushService;
  logger: Logger;
  pepper: string;
  /** The portal's origin, no trailing slash needed. */
  portalOrigin: string;
}

/**
 * MUT-1853 (epic MUT-1401, ADR-541, Q4): a bookkeeper asked the profile's owners (the creator and every co-owner) to
 * complete its tax details. Each ACTIVE owner who keeps accountant notices on gets one push naming the profile (Basel,
 * 2026-12-12; `profileId` opens Business details) and one mail naming the bookkeeper, the profile and the missing fields, never a
 * value. The route has already claimed the day's reminder, so this runs at most once a day per profile; the mail is keyed
 * on the claim's time, so a retry of the same claim never doubles it. Never throws and never changes the route's answer.
 */
export async function remindOwnersOfTaxDetails(
  deps: TaxDetailsReminderDeps,
  input: { organization: Organization; bookkeeper: Pick<UserRecord, 'displayName' | 'email'>; fields: readonly TaxIdentityMailField[]; at: Date },
): Promise<{ mailed: number; pushed: number }> {
  let mailed = 0;
  let pushed = 0;
  try {
    const { organization } = input;
    const origin = deps.portalOrigin.replace(/\/+$/, '');
    const name = input.bookkeeper.displayName.trim() || input.bookkeeper.email;
    const owners = await deps.store.memberships.listOwnersOf([organization.id]);
    for (const entry of owners) {
      const owner = await deps.store.users.getById(entry.userId);
      if (!owner || owner.status !== 'ACTIVE' || !mailWanted(owner.mailPrefs, 'accountantNotices')) continue;
      const shownName = await businessName(deps.store, organization, owner.locale);
      const push = await deps.push.notifyUser(owner.id, { kind: 'tax_details_reminder', vars: {}, names: { profile: shownName }, data: { profileId: organization.id, profileName: shownName }, eventKey: `${organization.id}:${input.at.toISOString()}` }, input.at);
      if (push.sent > 0) pushed += 1;
      const result = await deps.mailer.send({
        to: owner.email,
        template: 'tax-details-reminder',
        locale: owner.locale,
        vars: {
          bookkeeperName: name,
          profileName: shownName,
          fields: [...input.fields],
          link: `${origin}/p/${organization.id}?editProfile=${organization.id}&from=tax-reminder`,
          offLink: `${origin}/mail-off?mail=accountant-notices#${mailOffToken(deps.pepper, owner.id)}`,
        },
        headers: unsubscribeHeaders(origin, 'accountant-notices', deps.pepper, owner.id),
        idempotencyKey: `tax-details-reminder:${organization.id}:${input.at.toISOString()}:${owner.id}`,
      });
      if (result.status === 'sent') mailed += 1;
      else deps.logger.info({ template: 'tax-details-reminder', outcome: result.status }, 'tax details reminder mail not sent');
    }
  } catch (err) {
    deps.logger.error({ err, template: 'tax-details-reminder' }, 'tax details reminder failed');
  }
  return { mailed, pushed };
}
