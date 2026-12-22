import type { ServerEvents } from '../analytics/server-events.js';
import type { ConsentAnswerRecord, ConsentEventRecord, ConsentEventSurface, LedgerStore, SignupConsent } from '../repositories/ports.js';
import { consentEntry } from './catalog.js';
import type { ConsentChoice } from './rules.js';

/**
 * MUT-2318 (epic MUT-2316, ADR-724): marketing email is one consent of the catalog, `marketing_email`, with a history
 * (`consent_events`). It gates Product news and the come-back offer mail, and nothing else: account, security, billing
 * and service mail never read it. A person with no answer gets no marketing mail (a new account that left the box
 * unticked, an account made by an invite or the operator); every account that existed before it got one from the
 * migration's backfill (`existing_account`).
 *
 * Sources: `signup` (the sign-up screen's box), `settings` (the Product news switch), `unsubscribe` (a mail's link or a
 * mail client's one-click), `existing_account` (the backfill, never sent as an event), `pilot_offline` (a pilot grant:
 * the pilot agreed offline).
 */
export const MARKETING_EMAIL_ID = 'marketing_email';

export type MarketingEmailSource = 'signup' | 'settings' | 'unsubscribe' | 'existing_account' | 'pilot_offline';

/** The server event sent on every change except the backfill (docs/analytics/events.json `serverEvents`). */
export const MARKETING_EMAIL_CONSENT_CHANGED = 'marketing_email_consent_changed';

/**
 * An earlier opt-out a pilot grant never overrides: the person said no themselves. `existing_account` is among them: the
 * backfill wrote a no only for an account that had already turned Product news or offers off.
 */
const OWN_OPT_OUT_SOURCES: ReadonlySet<string> = new Set(['signup', 'settings', 'unsubscribe', 'existing_account']);

function currentVersion(): number {
  const entry = consentEntry(MARKETING_EMAIL_ID);
  if (!entry) throw new Error('consent catalog has no marketing_email entry');
  return entry.version;
}

/** Whether marketing mail may reach the person: a yes is on file. No answer, or a no, is off. */
export function marketingEmailOn(answers: readonly Pick<ConsentAnswerRecord, 'consentId' | 'choice'>[]): boolean {
  return answers.some((a) => a.consentId === MARKETING_EMAIL_ID && a.choice === 'yes');
}

export async function marketingEmailOf(store: Pick<LedgerStore, 'consents'>, userId: string): Promise<boolean> {
  return marketingEmailOn(await store.consents.answersOf(userId));
}

export interface MarketingEmailChange {
  on: boolean;
  source: MarketingEmailSource;
  surface: ConsentEventSurface;
  at: Date;
}

/** The history row a change writes, for a store that records it inside its own transaction (the sign-up redeem). */
export function marketingEmailRow(change: MarketingEmailChange): Omit<ConsentEventRecord, 'userId'> {
  const choice: ConsentChoice = change.on ? 'yes' : 'no';
  return { consentId: MARKETING_EMAIL_ID, version: currentVersion(), choice, source: change.source, surface: change.surface, at: change.at };
}

/** `marketing_email_consent_changed`: the choice, where it came from and on which surface; never the person. */
export function emitMarketingEmailChanged(events: ServerEvents | undefined, change: Pick<MarketingEmailChange, 'on' | 'source' | 'surface'>): void {
  if (!events || change.source === 'existing_account') return;
  events.emit(MARKETING_EMAIL_CONSENT_CHANGED, { choice: change.on ? 'in' : 'out', source: change.source, surface: change.surface });
}

/**
 * The one write path for everything but the sign-up redeem: the answer and its history row in one transaction, then
 * the event when it changed. Returns whether marketing mail is on now.
 */
export async function setMarketingEmail(store: Pick<LedgerStore, 'consents'>, userId: string, change: MarketingEmailChange, events?: ServerEvents): Promise<{ on: boolean; changed: boolean }> {
  const { answer, changed } = await store.consents.recordWithHistory({ userId, ...marketingEmailRow(change) });
  if (changed) emitMarketingEmailChanged(events, change);
  return { on: answer.choice === 'yes', changed };
}

/**
 * A pilot grant (MUT-2318 AC7): the pilot agreed to marketing mail offline, so it is turned on (`pilot_offline`),
 * unless the person already said no themselves (sign-up, settings, a mail's link, or an opt-out the backfill carried
 * over), which a grant never overrides.
 */
export async function marketingEmailForPilot(store: Pick<LedgerStore, 'consents'>, userId: string, at: Date, events?: ServerEvents): Promise<'on' | 'kept-opt-out' | 'unchanged'> {
  const answer = (await store.consents.answersOf(userId)).find((a) => a.consentId === MARKETING_EMAIL_ID);
  if (answer && answer.choice === 'no' && OWN_OPT_OUT_SOURCES.has(answer.source)) return 'kept-opt-out';
  const { changed } = await setMarketingEmail(store, userId, { on: true, source: 'pilot_offline', surface: 'operator', at }, events);
  return changed ? 'on' : 'unchanged';
}

/** A SIGNUP link's stored answers, read back strictly: anything malformed is treated as none (the older screens). */
export function signupConsentOf(raw: unknown): SignupConsent | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { termsVersion, marketingEmail } = raw as Record<string, unknown>;
  if (typeof termsVersion !== 'string' || typeof marketingEmail !== 'boolean') return null;
  return { termsVersion, marketingEmail };
}

/** The client a signed-in change came from: the phone says so in X-App-Platform (MUT-293); anything else is the portal. */
export function clientSurfaceOf(platformHeader: string | undefined): 'ios' | 'android' | 'portal' {
  const platform = platformHeader?.trim().toLowerCase();
  return platform === 'ios' || platform === 'android' ? platform : 'portal';
}
