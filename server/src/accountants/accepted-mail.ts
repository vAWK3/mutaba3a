import { mailOffToken } from '../email/mail-off-token.js';
import type { Mailer } from '../email/ports.js';
import { mailWanted, unsubscribeHeaders } from '../email/unsubscribe.js';
import type { Logger } from '../logger.js';
import type { AccountantGrantRecord, LedgerStore, UserRecord } from '../repositories/ports.js';
import { businessName } from '../business-brand/names.js';

export interface AcceptedMailDeps {
  store: LedgerStore;
  mailer: Mailer;
  logger: Logger;
  pepper: string;
  /** The portal's origin, no trailing slash needed. */
  portalOrigin: string;
}

/**
 * MUT-612 (epic MUT-601, ADR-384): the owner hears once when their accountant accepts the invite. One mail per owner of the
 * profile (the creator and every co-owner), keyed `grant-accepted:<grant>:<owner>` so a repeated accept or a retry never
 * sends twice. It respects the accountant-notices category (`mailWanted`) and carries the category's one-click unsubscribe.
 * Never throws and never changes the accept's answer, like the invite mail: a failed send is only logged. An accountant
 * who leaves sends nothing (a quiet in-app line only).
 */
export async function notifyOwnersAccepted(deps: AcceptedMailDeps, grant: AccountantGrantRecord, accountant: Pick<UserRecord, 'displayName' | 'email'>): Promise<void> {
  try {
    const organization = await deps.store.organizations.getById(grant.organizationId);
    if (!organization) return;
    const origin = deps.portalOrigin.replace(/\/+$/, '');
    const owners = await deps.store.memberships.listOwnersOf([organization.id]);
    const name = accountant.displayName.trim() || accountant.email;
    for (const entry of owners) {
      const owner = await deps.store.users.getById(entry.userId);
      if (!owner || owner.status !== 'ACTIVE' || !mailWanted(owner.mailPrefs, 'accountantNotices')) continue;
      const result = await deps.mailer.send({
        to: owner.email,
        template: 'accountant-accepted',
        locale: owner.locale,
        vars: {
          accountantName: name,
          profileName: await businessName(deps.store, organization, owner.locale),
          link: `${origin}/p/${organization.id}/profiles/${organization.id}/accountant`,
          offLink: `${origin}/mail-off?mail=accountant-notices#${mailOffToken(deps.pepper, owner.id)}`,
        },
        headers: unsubscribeHeaders(origin, 'accountant-notices', deps.pepper, owner.id),
        idempotencyKey: `grant-accepted:${grant.id}:${owner.id}`,
      });
      if (result.status !== 'sent') deps.logger.info({ template: 'accountant-accepted', outcome: result.status }, 'accountant accepted mail not sent');
    }
  } catch (err) {
    deps.logger.error({ err, template: 'accountant-accepted' }, 'accountant accepted mail failed');
  }
}
