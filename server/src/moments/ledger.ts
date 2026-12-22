import { createHash } from 'node:crypto';
import type { MomentEventRecord, LedgerStore, SessionRecord } from '../repositories/ports.js';
import type { MomentChannel, MomentEventKind } from './budget.js';
import { momentEntry, momentForConsent, momentForPromptKey, type MomentEntry } from './catalog.js';

/**
 * MUT-1224 (ADR-441): writing the moments ledger. Rows carry ids, the class, the channel and when; never content.
 */
const DAY_MS = 86_400_000;
/** Offline events keep their own time, within the budget's window; a device clock ahead counts as now (plan §3). */
export const CLAMP_PAST_MS = 7 * DAY_MS;
export const CLAMP_FUTURE_MS = 5 * 60_000;

export function clampEventTime(at: Date, now: Date): Date {
  const min = now.getTime() - CLAMP_PAST_MS;
  const max = now.getTime() + CLAMP_FUTURE_MS;
  return new Date(Math.min(max, Math.max(min, at.getTime())));
}

/** The in-app channel a session speaks for: a phone's bearer token or the portal's cookie. */
export const channelOfSession = (session: Pick<SessionRecord, 'kind'>): MomentChannel => (session.kind === 'device' ? 'phone' : 'portal');

/** A server-made client event id that fits the column: a readable prefix and a hash of what makes it unique. */
export function serverEventId(prefix: string, ...parts: string[]): string {
  return `${prefix}:${createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 40)}`;
}

export function ledgerRow(input: {
  userId: string;
  entry: MomentEntry;
  kind: MomentEventKind;
  channel: MomentChannel;
  at: Date;
  clientEventId: string;
  profileId?: string | null;
  answer?: string | null;
  meta?: Record<string, unknown> | null;
}): MomentEventRecord {
  return {
    userId: input.userId,
    profileId: input.profileId ?? null,
    momentId: input.entry.id,
    class: input.entry.class,
    kind: input.kind,
    channel: input.channel,
    answer: input.answer ?? null,
    interrupting: input.entry.interrupting,
    at: input.at,
    clientEventId: input.clientEventId,
    meta: input.meta ?? null,
  };
}

interface Reporter {
  warn: (obj: object, msg: string) => void;
}

/**
 * Best effort: the ledger never fails the request that triggered it (the answer itself is already stored). A failure is
 * logged; the rows are idempotent, so the next write of the same event lands once.
 */
export async function recordQuietly(store: Pick<LedgerStore, 'moments'>, rows: MomentEventRecord[], logger: Reporter | null): Promise<void> {
  if (rows.length === 0) return;
  try {
    await store.moments.record(rows);
  } catch (err) {
    logger?.warn({ err, event: 'moment_ledger_write_failed', momentId: rows[0]!.momentId }, 'moment ledger row not written');
  }
}

/**
 * An old client answered an ADR-383 ask through the prompts routes: it showed it and it was answered, both now. Two rows
 * (shown, answered), so an old app's asks count against the same budget.
 */
export async function recordLegacyPromptAnswer(
  store: Pick<LedgerStore, 'moments'>,
  input: { userId: string; key: string; answer: string; channel: MomentChannel; at: Date; profileId?: string | null; /** MUT-1647: the moment, when one key backs several. */ momentId?: string },
  logger: Reporter | null = null,
): Promise<void> {
  const entry = (input.momentId ? momentEntry(input.momentId) : null) ?? momentForPromptKey(input.key);
  if (!entry) return;
  const id = (kind: string) => serverEventId(`legacy-${kind}`, input.userId, input.key, input.profileId ?? '', String(input.at.getTime()));
  await recordQuietly(
    store,
    [
      ledgerRow({ userId: input.userId, entry, kind: 'shown', channel: input.channel, at: input.at, clientEventId: id('shown'), profileId: input.profileId ?? null, meta: { via: 'legacy' } }),
      ledgerRow({ userId: input.userId, entry, kind: 'answered', channel: input.channel, at: input.at, clientEventId: id('answered'), profileId: input.profileId ?? null, answer: input.answer, meta: { via: 'legacy' } }),
    ],
    logger,
  );
}

/**
 * A consent ask was answered (PUT /v1/me/consents, source prompt): it was shown and answered. A device-scope consent
 * keeps nothing about the answer (ADR-386), so only the `shown` row is written for it.
 */
export async function recordConsentAnswer(
  store: Pick<LedgerStore, 'moments'>,
  input: { userId: string; consentId: string; version: number; choice: string; deviceScope: boolean; channel: MomentChannel; at: Date },
  logger: Reporter | null = null,
): Promise<void> {
  const entry = momentForConsent(input.consentId);
  if (!entry) return;
  const id = (kind: string) => serverEventId(`consent-${kind}`, input.userId, input.consentId, String(input.version), String(input.at.getTime()));
  const rows = [ledgerRow({ userId: input.userId, entry, kind: 'shown', channel: input.channel, at: input.at, clientEventId: id('shown') })];
  if (!input.deviceScope) rows.push(ledgerRow({ userId: input.userId, entry, kind: 'answered', channel: input.channel, at: input.at, clientEventId: id('answered'), answer: input.choice === 'yes' ? 'accept' : 'stop' }));
  await recordQuietly(store, rows, logger);
}

/** A push the server sent (the daily check-in sweep today; MUT-1247 the rest), once per id. */
export async function recordServerPush(store: Pick<LedgerStore, 'moments'>, input: { userId: string; entry: MomentEntry; at: Date; clientEventId: string }, logger: Reporter | null = null): Promise<void> {
  await recordQuietly(store, [ledgerRow({ userId: input.userId, entry: input.entry, kind: 'sent', channel: 'push_server', at: input.at, clientEventId: input.clientEventId })], logger);
}

/**
 * MUT-1233: the monthly product-news email went to these people. One `sent` row, channel `email`, per person and month, for the
 * record only: the moments budget counts shown in-app moments and sent pushes, never email, so nothing is spent. The moment id
 * `news.product` is not a catalog entry (nothing chooses it); the class is the nearest one, `commercial`, and the id is
 * idempotent (`news:<month>:<user>`), so a re-run writes nothing new.
 */
export const PRODUCT_NEWS_MOMENT_ID = 'news.product';
export async function recordProductNewsSent(store: Pick<LedgerStore, 'moments'>, sends: ReadonlyArray<{ userId: string; month: string; at: Date }>, logger: Reporter | null = null): Promise<void> {
  const rows: MomentEventRecord[] = sends.map((s) => ({
    userId: s.userId,
    profileId: null,
    momentId: PRODUCT_NEWS_MOMENT_ID,
    class: 'commercial',
    kind: 'sent',
    channel: 'email',
    answer: null,
    interrupting: false,
    at: s.at,
    clientEventId: `news:${s.month}:${s.userId}`,
    meta: { month: s.month },
  }));
  await recordQuietly(store, rows, logger);
}
