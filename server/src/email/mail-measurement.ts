import type { ServerEvents, ServerEventProperties } from '../analytics/server-events.js';
import type { Logger } from '../logger.js';
import type { UsedFeature } from '../moments/ladder.js';
import { ladderOf } from '../prompts/feature-facts.js';
import type { LedgerStore, MailSendRecord, UserLocale } from '../repositories/ports.js';

/**
 * MUT-2052 (epic MUT-2048, ADR-745): what a campaign mail did. A sender records each mail that was sent, the reader's
 * clicks come in through `routes/mail-measurement.ts`, and a daily job looks whether the person then used the feature the
 * mail teaches. All of it runs only with MAIL_LINK_TRACKING on (the callers check it), but for one thing: the weekly guide
 * records its sends either way, since "never the same guide twice" reads them (MUT-2053).
 */
const DAY_MS = 86_400_000;
/** How long after a mail a first use of its feature counts for it. Bounces and opt-outs are counted over the same days. */
export const CONVERSION_DAYS = 7;
/** A click this soon after the send is a link scanner's, kept but not counted. */
export const PREFETCH_MS = 60_000;
/** 13 months: a campaign can be compared with last year's. */
export const MAIL_MEASUREMENT_RETENTION_MS = 395 * DAY_MS;
const PAGE = 200;

export const CAMPAIGN_MAILS = ['product-news', 'weekly-guide'] as const;
export type CampaignMail = (typeof CAMPAIGN_MAILS)[number];

const snake = (text: string) => text.replace(/-/g, '_').replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
/** The contract takes no free text: a month `2026-12` goes out as 202612, a week `2026-W52` as 202652; `mail` tells them apart. */
const campaignNumber = (campaign: string) => Number(campaign.replace(/\D/g, ''));
const eventOf = (send: Pick<MailSendRecord, 'mail' | 'campaign' | 'feature'>, extra: ServerEventProperties = {}): ServerEventProperties => ({
  mail: snake(send.mail),
  campaign: campaignNumber(send.campaign),
  ...extra,
  ...(send.feature ? { feature: snake(send.feature) } : {}),
});

export interface MailSendInput {
  /** `mailSendId(...)`: the id the mail's links carry. */
  id: string;
  userId: string;
  mail: CampaignMail;
  /** `YYYY-MM` or `YYYY-Www`. */
  campaign: string;
  /** The feature the mail teaches, one the person has not used yet; absent = no conversion for this mail. */
  feature?: UsedFeature;
  locale: UserLocale;
  at: Date;
}

/** Call once the mailer answered `sent`. Once per id. A failure is logged, never thrown: the mail has already gone. `events` null (MAIL_LINK_TRACKING off) = no event. */
export async function recordMailSend(deps: { store: Pick<LedgerStore, 'mailMeasurement'>; events: ServerEvents | null; logger: Pick<Logger, 'warn'> }, input: MailSendInput): Promise<void> {
  const send = { id: input.id, userId: input.userId, mail: input.mail, campaign: input.campaign, feature: input.feature ?? null, locale: input.locale, sentAt: input.at };
  try {
    if (await deps.store.mailMeasurement.recordMailSend(send)) deps.events?.emit('mail_sent', eventOf(send));
  } catch (err) {
    deps.logger.warn({ err, mail: input.mail, campaign: input.campaign }, 'mail send not recorded');
  }
}

/** A click on a link whose signature holds. Emits only for a person's first counted click on that link. */
export async function recordMailClick(deps: { store: Pick<LedgerStore, 'mailMeasurement'>; events: ServerEvents }, click: { sendId: string; link: number }, now: Date): Promise<void> {
  const send = await deps.store.mailMeasurement.sendOf(click.sendId);
  // The person was erased, or the send is past its 13 months: there is nothing to count it for.
  if (!send) return;
  const prefetch = now.getTime() - send.sentAt.getTime() < PREFETCH_MS;
  const outcome = await deps.store.mailMeasurement.recordClick({ sendId: send.id, linkId: String(click.link), at: now, prefetch });
  if (outcome === 'new' && !prefetch) deps.events.emit('mail_link_clicked', eventOf(send, { link: click.link }));
}

export interface MailConversionRun {
  checked: number;
  converted: number;
  closed: number;
  failed: number;
}

/**
 * The daily check. An open send whose feature the person now uses is converted; one older than 7 days is closed without
 * looking, so a use after the window is never counted (a use in the hours between the last run and the window's end is
 * missed instead). A person who can't be read is counted `failed` and tried again tomorrow.
 */
export async function runMailConversions(deps: { store: LedgerStore; events: ServerEvents; logger: Pick<Logger, 'info' | 'warn'> }, now: Date): Promise<MailConversionRun> {
  const { store, events, logger } = deps;
  const run: MailConversionRun = { checked: 0, converted: 0, closed: 0, failed: 0 };
  const used = new Map<string, ReadonlySet<string>>();
  let after: string | null = null;
  for (;;) {
    const page: MailSendRecord[] = await store.mailMeasurement.openConversions({ after, limit: PAGE });
    if (page.length === 0) break;
    after = page[page.length - 1]!.id;
    for (const send of page) {
      run.checked++;
      const age = now.getTime() - send.sentAt.getTime();
      try {
        if (age > CONVERSION_DAYS * DAY_MS) {
          await store.mailMeasurement.closeConversion(send.id, now);
          run.closed++;
          continue;
        }
        let features = used.get(send.userId);
        if (!features) {
          features = (await ladderOf(store, send.userId, now, { rungs: [], periodReviewedOnPhone: false })).used;
          used.set(send.userId, features);
        }
        if (!features.has(send.feature!)) continue;
        if (await store.mailMeasurement.markConverted(send.id, now)) {
          run.converted++;
          events.emit('mail_converted', eventOf(send, { days: Math.floor(age / DAY_MS) }));
        }
      } catch (err) {
        run.failed++;
        logger.warn({ err, sendId: send.id }, 'mail conversion check failed');
      }
    }
  }
  logger.info({ job: 'mail-conversions', ...run }, 'mail conversions checked');
  return run;
}
