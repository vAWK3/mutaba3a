import { mailOffToken } from '../email/mail-off-token.js';
import type { Mailer, TaxIdentityMailField } from '../email/ports.js';
import { mailWanted, unsubscribeHeaders } from '../email/unsubscribe.js';
import type { Logger } from '../logger.js';
import type { LedgerStore, Organization, UserRecord } from '../repositories/ports.js';
import { businessName } from '../business-brand/names.js';

export interface TaxIdentityChangedMailDeps {
  store: LedgerStore;
  mailer: Mailer;
  logger: Logger;
  pepper: string;
  /** The portal's origin, no trailing slash needed. */
  portalOrigin: string;
}

/**
 * MUT-1410 (epic MUT-1400, ADR-474 d5): the accountant saved a change to a client's business details; every owner of the
 * profile (the creator and every co-owner) gets one mail naming the fields changed, never a value. Keyed
 * `tax-identity-changed:<profile>:<version after the save>:<owner>`, so a retry never doubles it and every save that
 * changed something is its own mail. A save that changed nothing calls nothing. Owners who turned accountant notices off
 * get no mail; Business details still marks the fields «Changed by your accountant» until they open it (the in-app notice).
 * Never throws and never changes the save's answer.
 */
export async function notifyOwnersTaxIdentityChanged(
  deps: TaxIdentityChangedMailDeps,
  input: { organization: Organization; accountant: Pick<UserRecord, 'displayName' | 'email'>; fields: readonly TaxIdentityMailField[]; version: number },
): Promise<void> {
  if (input.fields.length === 0) return;
  try {
    const { organization } = input;
    const origin = deps.portalOrigin.replace(/\/+$/, '');
    const name = input.accountant.displayName.trim() || input.accountant.email;
    const owners = await deps.store.memberships.listOwnersOf([organization.id]);
    for (const entry of owners) {
      const owner = await deps.store.users.getById(entry.userId);
      if (!owner || owner.status !== 'ACTIVE' || !mailWanted(owner.mailPrefs, 'accountantNotices')) continue;
      const result = await deps.mailer.send({
        to: owner.email,
        template: 'tax-identity-changed',
        locale: owner.locale,
        vars: {
          accountantName: name,
          profileName: await businessName(deps.store, organization, owner.locale),
          fields: [...input.fields],
          link: `${origin}/p/${organization.id}?editProfile=${organization.id}`,
          offLink: `${origin}/mail-off?mail=accountant-notices#${mailOffToken(deps.pepper, owner.id)}`,
        },
        headers: unsubscribeHeaders(origin, 'accountant-notices', deps.pepper, owner.id),
        idempotencyKey: `tax-identity-changed:${organization.id}:${input.version}:${owner.id}`,
      });
      if (result.status !== 'sent') deps.logger.info({ template: 'tax-identity-changed', outcome: result.status }, 'tax identity changed mail not sent');
    }
  } catch (err) {
    deps.logger.error({ err, template: 'tax-identity-changed' }, 'tax identity changed mail failed');
  }
}
