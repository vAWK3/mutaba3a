import type { Mailer } from '../email/ports.js';
import type { Logger } from '../logger.js';
import type { EventPush } from '../push/event-push.js';
import type { LedgerStore, UserLocale, UserRecord } from '../repositories/ports.js';
import { businessName } from '../business-brand/names.js';

/**
 * MUT-2528 (ADR-771): whoever invited a co-owner or a firm member hears that the invitation was taken: a mail that names the
 * person, and a push with its bell row that names only the business. An accountant's invite has its own (`accountant_accepted`).
 */
export interface JoinedNoticeDeps {
  store: Pick<LedgerStore, 'organizations' | 'users' | 'memberships' | 'businessBrand'>;
  mailer: Mailer;
  eventPush: EventPush;
  logger: Pick<Logger, 'info' | 'error'>;
}

export interface JoinedNotice {
  invitedByUserId: string | null;
  organizationId: string;
  accepter: Pick<UserRecord, 'displayName' | 'email'>;
  /** The invite's language, for the mail. */
  locale: UserLocale;
  /** The portal's origin, for the mail's link. */
  origin: string;
  /** One per invitation: a retry lands once. */
  mailKey: string;
}

/** Never throws: the accept has already happened. */
export async function tellInviterOfJoin(deps: JoinedNoticeDeps, joined: JoinedNotice, now: Date): Promise<void> {
  const { store, mailer, eventPush, logger } = deps;
  try {
    if (!joined.invitedByUserId) return;
    const [organization, inviter] = await Promise.all([store.organizations.getById(joined.organizationId), store.users.getById(joined.invitedByUserId)]);
    if (!organization || !inviter) return;
    const result = await mailer.send({
      to: inviter.email,
      template: 'owner-invite-accepted',
      locale: joined.locale,
      vars: { name: joined.accepter.displayName.trim() || joined.accepter.email, profileName: await businessName(store, organization, joined.locale), link: `${joined.origin.replace(/\/+$/, '')}/p/${organization.id}` },
      idempotencyKey: joined.mailKey,
    });
    if (result.status !== 'sent') logger.info({ template: 'owner-invite-accepted', outcome: result.status }, 'joined note not sent');
    // An inviter who has left the business since hears nothing on their phone: the line names it.
    if (!(await store.memberships.find(inviter.id, organization.id))) return;
    await eventPush.send(inviter.id, 'member_joined', { eventKey: joined.mailKey, data: { profileId: organization.id }, names: { profile: await businessName(store, organization, inviter.locale) } }, now);
  } catch (err) {
    logger.error({ err, template: 'owner-invite-accepted' }, 'joined note failed');
  }
}
