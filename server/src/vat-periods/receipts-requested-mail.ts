import { mailOffToken } from '../email/mail-off-token.js';
import type { Mailer } from '../email/ports.js';
import { mailWanted, unsubscribeHeaders } from '../email/unsubscribe.js';
import type { Logger } from '../logger.js';
import type { LedgerStore, Organization, UserRecord } from '../repositories/ports.js';
import { vatPackFor } from './pack.js';
import { businessName } from '../business-brand/names.js';

export interface ReceiptsRequestedMailDeps {
  store: LedgerStore;
  mailer: Mailer;
  logger: Logger;
  pepper: string;
  portalOrigin: string;
}

/**
 * MUT-614 (epic MUT-601, ADR-384): the accountant asks a client for missing receipts; every owner of the profile gets one mail
 * from the accountant's name (not MTB3A's): how many, which period, the accountant's note, a link to the receipts. No amounts.
 * Key `receipts-asked:<org>:<period>:<ask number>:<owner>`: one mail per ask, so a retry never doubles it, and the second
 * ask (the limit) mails again. Owners who turned accountant notices off get nothing; the in-app card still shows. Never
 * throws and never changes the ask's answer.
 */
export async function notifyOwnersReceiptsRequested(
  deps: ReceiptsRequestedMailDeps,
  input: { organization: Organization; periodKey: string; country: string | null; accountant: Pick<UserRecord, 'displayName' | 'email'>; count: number; note: string | null; askNumber: number },
): Promise<void> {
  try {
    const { organization, periodKey, accountant } = input;
    const period = vatPackFor(input.country).vat.periods.fromKey(periodKey);
    if (!period) return;
    const origin = deps.portalOrigin.replace(/\/+$/, '');
    const owners = await deps.store.memberships.listOwnersOf([organization.id]);
    for (const entry of owners) {
      const owner = await deps.store.users.getById(entry.userId);
      if (!owner || owner.status !== 'ACTIVE' || !mailWanted(owner.mailPrefs, 'accountantNotices')) continue;
      const result = await deps.mailer.send({
        to: owner.email,
        template: 'receipts-requested',
        locale: owner.locale,
        vars: {
          accountantName: accountant.displayName.trim() || accountant.email,
          profileName: await businessName(deps.store, organization, owner.locale),
          period: { kind: period.kind, year: period.year, firstMonth: period.firstMonth, lastMonth: period.lastMonth },
          count: input.count,
          note: input.note,
          link: `${origin}/p/${organization.id}/expenses/receipts`,
          offLink: `${origin}/mail-off?mail=accountant-notices#${mailOffToken(deps.pepper, owner.id)}`,
        },
        headers: unsubscribeHeaders(origin, 'accountant-notices', deps.pepper, owner.id),
        idempotencyKey: `receipts-asked:${organization.id}:${periodKey}:${input.askNumber}:${owner.id}`,
      });
      if (result.status !== 'sent') deps.logger.info({ template: 'receipts-requested', outcome: result.status }, 'receipts requested mail not sent');
    }
  } catch (err) {
    deps.logger.error({ err, template: 'receipts-requested' }, 'receipts requested mail failed');
  }
}
