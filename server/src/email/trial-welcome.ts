import { cardTrialDaysOf, planOf, type CardTrialFacts } from '../billing/card-trial-mail.js';
import type { SubscriptionChange } from '../billing/stripe/sync.js';
import type { Logger } from '../logger.js';
import type { BillingTierRecord, LedgerStore } from '../repositories/ports.js';
import type { WelcomeTrial } from './ports.js';
import type { WelcomeMail } from './welcome.js';

/**
 * MUT-2075 (ADR-527): a card trial's start is not a mail of its own. From the Stripe webhook's own news (a reconcile's
 * first sight of an old subscription is not news) the payer's one welcome goes out, with the plan and the trial's last
 * day, unless the account has had its welcome already: the send-log key `welcome:<userId>` keeps it once, so a replayed
 * webhook, an account welcomed at sign-up and a person who starts a second trial get nothing more. WELCOME_MAIL off, a
 * payer or a tier we don't know, no portal origin (the step links need it): nothing. Stripe unreadable, or no trial end:
 * the welcome goes without the trial block. Best effort: a failure is logged and never the sync's.
 */
export interface TrialWelcomeDeps {
  welcome: WelcomeMail;
  store: Pick<LedgerStore, 'users'>;
  /** The checkout door's read of a subscription; absent when Stripe is not configured. */
  stripe: { cardTrialOf(stripeSubscriptionId: string): Promise<CardTrialFacts | null> } | undefined;
  /** PORTAL_ORIGIN; the sign-in and step links hang off it. */
  portalOrigin: string | null | undefined;
  logger: Logger;
}

const TRIAL_TIERS: ReadonlySet<string> = new Set(['SOLO', 'BUSINESS', 'FIRM']);

/** Is this change a paid trial that just began? Pure. */
export const startsCardTrial = (change: SubscriptionChange): boolean =>
  change.fromWebhook && change.outcome === 'created' && change.status === 'trialing' && TRIAL_TIERS.has(change.tier.toUpperCase());

async function trialOf(deps: TrialWelcomeDeps, change: SubscriptionChange): Promise<WelcomeTrial | undefined> {
  try {
    const facts = (await deps.stripe?.cardTrialOf(change.subscriptionId)) ?? null;
    if (!facts?.trialEnd) return undefined;
    return { plan: planOf(facts.lookupKey, change.tier.toUpperCase() as BillingTierRecord), endDate: cardTrialDaysOf(facts.trialEnd).endDate };
  } catch (err) {
    deps.logger.warn({ err, subscriptionId: change.subscriptionId }, 'trial welcome: the trial could not be read, welcome goes without it');
    return undefined;
  }
}

export async function sendTrialWelcome(deps: TrialWelcomeDeps, payerUserId: string, change: SubscriptionChange): Promise<void> {
  if (!startsCardTrial(change) || !deps.welcome.enabled || !deps.portalOrigin) return;
  try {
    const user = await deps.store.users.getById(payerUserId);
    if (!user) return;
    const trial = await trialOf(deps, change);
    await deps.welcome.send({ id: user.id, email: user.email, locale: user.locale }, 'signup', `${deps.portalOrigin.replace(/\/+$/, '')}/`, trial);
  } catch (err) {
    deps.logger.error({ err, code: 'trial_welcome_failed' }, 'trial welcome not sent');
  }
}
