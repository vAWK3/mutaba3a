import { routedAccountantsOf } from '../accountants/alert-routing.js';
import { mailOffToken } from '../email/mail-off-token.js';
import type { Mailer } from '../email/ports.js';
import { mailWanted, unsubscribeHeaders } from '../email/unsubscribe.js';
import { todayIn } from '../dates.js';
import type { Logger } from '../logger.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { vatPackFor } from './pack.js';
import { businessName } from '../business-brand/names.js';

export interface PeriodReadyMailDeps {
  store: LedgerStore;
  mailer: Mailer;
  logger: Logger;
  pepper: string;
  /** The portal's origin, no trailing slash needed. */
  portalOrigin: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * MUT-613 (epic MUT-601, ADR-384): the owner's "Send to my accountant" (the Done) tells every accountant with an ACTIVE grant
 * on the profile. One mail each: the profile's name, the period, two counts (expenses and expenses with a receipt, never an
 * amount: ADR-159) and one link to the client's books, where the Excel report and the receipts download. The key
 * `period-ready:<org>:<period>:<accountant>:<day>` (the day in the profile's zone) gives at most one mail per period per
 * accountant per day, so marking again after edits tells them again, but a double tap doesn't. Accountants who turned the
 * accountant-notices category off get nothing. Never throws and never changes the Done's answer.
 */
export async function notifyAccountantsPeriodReady(deps: PeriodReadyMailDeps, organization: Organization, periodKey: string, country: string | null, at: Date): Promise<void> {
  try {
    const period = vatPackFor(country).vat.periods.fromKey(periodKey);
    if (!period) return;
    // MUT-1550: an office's client reaches its account manager, else the office owners; otherwise the grant's holder.
    const recipients = await routedAccountantsOf(deps.store, organization.id);
    if (recipients.length === 0) return;
    const [counts] = await deps.store.reminders.periodCounts(organization.id, [period]);
    const origin = deps.portalOrigin.replace(/\/+$/, '');
    const from = `${period.year}-${pad(period.firstMonth)}`;
    const to = `${period.year}-${pad(period.lastMonth)}`;
    const link = `${origin}/client-books/${organization.id}?from=${from}&to=${to}`;
    let day: string;
    try {
      day = todayIn(organization.timezone, at);
    } catch {
      day = todayIn('UTC', at);
    }
    for (const recipient of recipients) {
      const accountant = await deps.store.users.getById(recipient.userId);
      if (!accountant || accountant.status !== 'ACTIVE' || !mailWanted(accountant.mailPrefs, 'accountantNotices')) continue;
      const result = await deps.mailer.send({
        to: accountant.email,
        template: 'period-ready',
        locale: accountant.locale,
        vars: {
          profileName: await businessName(deps.store, organization, accountant.locale),
          period: { kind: period.kind, year: period.year, firstMonth: period.firstMonth, lastMonth: period.lastMonth },
          expenses: counts?.expenses ?? 0,
          withReceipt: counts?.withReceipt ?? 0,
          link,
          offLink: `${origin}/mail-off?mail=accountant-notices#${mailOffToken(deps.pepper, accountant.id)}`,
        },
        headers: unsubscribeHeaders(origin, 'accountant-notices', deps.pepper, accountant.id),
        idempotencyKey: `period-ready:${organization.id}:${periodKey}:${accountant.id}:${day}`,
      });
      if (result.status !== 'sent') deps.logger.info({ template: 'period-ready', outcome: result.status }, 'period ready mail not sent');
      else deps.logger.info({ event: 'client_alert_routed', kind: 'period_ready', to: recipient.to }, 'client_alert_routed');
    }
  } catch (err) {
    deps.logger.error({ err, template: 'period-ready' }, 'period ready mail failed');
  }
}
