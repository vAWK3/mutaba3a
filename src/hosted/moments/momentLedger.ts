import { api, type Schemas } from '../api/client';
import { trackMomentAnswered, trackMomentShown, type MomentAnswer } from '../analytics/portalAnalytics';
import { markTabMomentUsed } from './momentSession';
import { useMomentStore, type ChosenMoment } from './momentStore';
import { portalMomentOf, type MomentSlot } from './portalMoments';

/**
 * MUT-1226 (ADR-441, ADR-443): the portal writes the moments ledger through POST /v1/me/moments/events and counts its
 * two telemetry events (opted in only; `trackPortal` checks).
 *
 *   shown       once the moment has been fully on screen for 1 s; a consent moment writes none (PUT /v1/me/consents writes
 *               its own shown and answered rows, so a second one would spend the week twice)
 *   suppressed  `not_seen`: it left the screen before that second; spends nothing
 *   answered    the person's answer. A prompt moment's answer is applied by the server in the same call (ADR-383), so the
 *               ask's own legacy answer route is not called again; a client moment keeps its own state calls
 *
 * A failed `shown` or `suppressed` waits in memory and goes out with the next call; nothing is stored on the device.
 */

type EventInput = Schemas['MomentEventInput'];

let outbox: EventInput[] = [];

function newId(prefix: string): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}:${random}`.slice(0, 64);
}

function eventOf(chosen: ChosenMoment, kind: EventInput['kind'], extra: { answer?: MomentAnswer; reason?: string } = {}): EventInput {
  return {
    clientEventId: newId(`${chosen.moment.id}.${extra.answer ?? extra.reason ?? kind}`),
    momentId: chosen.moment.id,
    kind,
    channel: 'portal',
    at: new Date().toISOString(),
    // A profile ask (MUT-609's offer) names its profile, which the server needs to apply the answer to the right one.
    ...(chosen.moment.payload?.profileId ? { profileId: chosen.moment.payload.profileId } : {}),
    ...(extra.answer ? { answer: extra.answer } : {}),
    meta: { slot: chosen.slot, ...(extra.reason ? { reason: extra.reason } : {}) },
  };
}

/** Send what is waiting plus `events`; on a failure everything stays waiting. Resolves true when the server took it. */
export async function postEvents(events: EventInput[]): Promise<boolean> {
  const batch = [...outbox, ...events].slice(-50);
  if (batch.length === 0) return true;
  outbox = batch;
  try {
    await api.postMomentEvents(batch);
    outbox = [];
    return true;
  } catch {
    return false;
  }
}

/** Test seam. */
export function resetLedgerOutbox(): void {
  outbox = [];
}

const isConsent = (id: string) => portalMomentOf(id)?.source === 'consent';

/** The chosen moment stayed fully on screen for 1 s. */
export async function recordShown(chosen: ChosenMoment): Promise<void> {
  const store = useMomentStore.getState();
  if (store.shownPosted) return;
  store.markShown();
  markTabMomentUsed(chosen.moment.id);
  trackMomentShown(chosen.moment.id, chosen.moment.class, chosen.slot);
  if (!isConsent(chosen.moment.id)) await postEvents([eventOf(chosen, 'shown')]);
}

/** It left the screen before the second was up. It is not chosen again before a reload; the person's session is not spent. */
export async function recordNotSeen(chosen: ChosenMoment): Promise<void> {
  const store = useMomentStore.getState();
  store.spend(chosen.moment.id);
  store.clear();
  if (!isConsent(chosen.moment.id)) await postEvents([eventOf(chosen, 'suppressed', { reason: 'not_seen' })]);
}

export type AnswerResult = 'none' | 'done' | 'failed';

/**
 * The person answered the chosen moment `id`. Returns `none` when the arbiter did not choose it (a drawer opened another
 * way, the flag off): the caller then answers the old way. `failed` leaves the moment up when `keepOnFailure`, so its
 * buttons come back; otherwise it goes and the old behaviour (gone for this visit) holds.
 */
export async function answerMoment(id: string, answer: MomentAnswer, options: { keepOnFailure?: boolean } = {}): Promise<AnswerResult> {
  const store = useMomentStore.getState();
  const chosen = store.chosen;
  if (!chosen || chosen.moment.id !== id) return 'none';
  const notShownYet = !store.shownPosted;
  markTabMomentUsed(id);
  const events: EventInput[] = [];
  // Answering within the second proves it was seen: write the shown row first.
  if (notShownYet) {
    store.markShown();
    trackMomentShown(id, chosen.moment.class, chosen.slot);
    if (!isConsent(id)) events.push(eventOf(chosen, 'shown'));
  }
  if (!isConsent(id)) events.push(eventOf(chosen, 'answered', { answer }));
  const ok = events.length === 0 ? true : await postEvents(events);
  if (!ok && options.keepOnFailure) return 'failed';
  trackMomentAnswered(id, answer);
  store.spend(id);
  store.clear();
  return ok ? 'done' : 'failed';
}

/**
 * MUT-1248 (plan §1.8): the person took back a "Fewer like this" within its toast. The moment is long gone from the
 * store, so the row is written from its id and slot; the server restores the lowered group (within 10 s, idempotent).
 */
export async function undoMoment(id: string, slot: MomentSlot): Promise<boolean> {
  const stub = { moment: { id } as ChosenMoment['moment'], slot };
  trackMomentAnswered(id, 'undo');
  return postEvents([eventOf(stub, 'answered', { answer: 'undo' })]);
}
