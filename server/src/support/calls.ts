import { ApiError } from '../errors.js';
import { SUPPORTED_CURRENCIES } from '../money.js';
import { localDateOf, nextDate, weekdayOf, zonedInstant } from './clock.js';
import { CALL_NOT_IN_PLAN_REPLY, callbackOfferBody, onlineOfferBody, onsiteNoteBody, outcomeNoteBody } from './call-copy.js';
import type { SupportCallOutcome, SupportCallRecord, SupportMessageRecord, SupportThreadRecord } from './records.js';
import { firstReplyCounted, staffReplyPatch, type SupportEvents, type SupportStore } from './service.js';
import { callAllowanceOf, type SupportSettingsRecord } from './settings.js';

/**
 * MUT-1245 (S6, epic MUT-1238, ADR-499): escalate a thread to a call.
 *
 *   offerCall      staff offer an online call (a Google appointment link), a callback (1-3 future times) or an on-site
 *                  quote. The offer is a staff reply in the person's locale (an on-site quote: a staff note), so every
 *                  client and the reply mail show it unchanged (C5). Online and callback count against the plan's calls a
 *                  quarter (support settings, never plan limits); past it, 409 CALL_NOT_IN_PLAN unless `exception`.
 *   recordBooked   staff record the time the person booked on Google's page (online).
 *   pickCall       the person picks one of the callback times and confirms a phone number: the pick is the booking.
 *   recordOutcome  held, no show or cancelled, with a staff note on the thread.
 *
 * The phone number is personal data: it is stored on the call and shown to operators, never logged, mailed, pushed or
 * sent as an event.
 */
export const CALL_SLOTS_MAX = 3;
/** The sweep reminds the owner this long before a booked call. */
export const CALL_REMINDER_LEAD_MS = 30 * 60_000;
/** A callback time is at most this far ahead. */
export const CALL_SLOT_HORIZON_DAYS = 60;
export const CALL_LINK_MAX = 500;
export const CALL_NOTE_MAX = 500;
/** C1: the only booking pages accepted for an online call (Basel 2026-12-08). */
export const CALL_LINK_HOSTS: readonly string[] = ['calendar.app.google', 'calendar.google.com', 'meet.google.com'];
/** C2: the console suggests Tuesday and Thursday, at these minutes after the desk's opening, inside its hours. */
export const CALL_SUGGESTED_WEEKDAYS: readonly number[] = [2, 4];
const SUGGESTED_OFFSETS_MIN = [60, 300];
const DAY_MS = 86_400_000;
const E164 = /^\+[1-9][0-9]{7,14}$/;

export interface CallAllowanceView {
  plan: string;
  /** Calls a quarter; null = by exception only. */
  allowance: number | null;
  used: number;
}

/** A Google appointment page, Calendar or Meet link: https, one of the three hosts, no credentials, no port. */
export function isBookingLink(raw: string): boolean {
  if (raw.length > CALL_LINK_MAX) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && CALL_LINK_HOSTS.includes(url.hostname) && !url.username && !url.password && !url.port;
}

/** An E.164 number from what the person typed (spaces, dashes, dots and brackets dropped), or null. */
export function phoneOf(raw: string): string | null {
  const digits = raw.trim().replace(/[\s\-.()]/g, '');
  return E164.test(digits) ? digits : null;
}

/** The calendar quarter around `now` in the zone, as instants [from, to). */
export function quarterOf(now: Date, timeZone: string): { from: Date; to: Date } {
  const [y, m] = localDateOf(now, timeZone).split('-').map(Number) as [number, number];
  const first = Math.floor((m - 1) / 3) * 3 + 1;
  const day = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}-01`;
  const next = first + 3 > 12 ? day(y + 1, 1) : day(y, first + 3);
  return { from: new Date(zonedInstant(day(y, first), 0, timeZone)), to: new Date(zonedInstant(next, 0, timeZone)) };
}

/**
 * C2: the next Tuesday and Thursday times inside the desk's hours (an hour after opening and five after, when the day is
 * long enough), from tomorrow, skipping holidays and days off: up to `count`, ascending. When neither Tuesday nor Thursday
 * is a working day, any working day.
 */
export function suggestedCallSlots(now: Date, settings: Pick<SupportSettingsRecord, 'timezone' | 'workingDays' | 'startMinute' | 'endMinute' | 'holidays'>, count = CALL_SLOTS_MAX): Date[] {
  const preferred = CALL_SUGGESTED_WEEKDAYS.filter((d) => settings.workingDays.includes(d));
  const days = preferred.length > 0 ? preferred : settings.workingDays;
  const minutes = SUGGESTED_OFFSETS_MIN.map((o) => settings.startMinute + o).filter((m) => m + 30 <= settings.endMinute);
  if (minutes.length === 0 && settings.endMinute > settings.startMinute) minutes.push(settings.startMinute);
  const out: Date[] = [];
  let day = nextDate(localDateOf(now, settings.timezone));
  for (let i = 0; i < 21 && out.length < count; i += 1, day = nextDate(day)) {
    if (!days.includes(weekdayOf(day)) || settings.holidays.includes(day)) continue;
    for (const minute of minutes) if (out.length < count) out.push(new Date(zonedInstant(day, minute, settings.timezone)));
  }
  return out;
}

/** The requester's calls this quarter against their plan's allowance. A signed-out ask has no plan: by exception only. */
export async function callAllowanceFor(store: SupportStore, thread: SupportThreadRecord, plan: string, now: Date): Promise<CallAllowanceView> {
  const settings = await store.support.settings();
  const { from, to } = quarterOf(now, settings.timezone);
  const used = thread.userId ? await store.support.countCallsOffered({ userId: thread.userId, from, to }) : 0;
  return { plan, allowance: callAllowanceOf(settings.callAllowance, plan), used };
}

export type OfferCallInput =
  | { kind: 'callback'; slots: readonly Date[]; exception: boolean }
  | { kind: 'online'; link: string; exception: boolean }
  | { kind: 'onsite'; quoteMinor: number; quoteCurrency: string; note: string | null };

function invalid(message: string, field: string): never {
  throw new ApiError('VALIDATION_FAILED', message, { field });
}

function checkedSlots(slots: readonly Date[], now: Date): Date[] {
  if (slots.length < 1 || slots.length > CALL_SLOTS_MAX) invalid(`Offer 1 to ${CALL_SLOTS_MAX} times`, 'slots');
  const times = [...new Set(slots.map((s) => s.getTime()))];
  if (times.length !== slots.length) invalid('The times must differ', 'slots');
  const horizon = now.getTime() + CALL_SLOT_HORIZON_DAYS * DAY_MS;
  if (times.some((t) => Number.isNaN(t) || t <= now.getTime() || t > horizon)) invalid(`Times must be in the next ${CALL_SLOT_HORIZON_DAYS} days`, 'slots');
  return times.sort((a, b) => a - b).map((t) => new Date(t));
}

/** C3-C5: the offer. Throws 409 CALL_NOT_IN_PLAN past the allowance (details: plan, allowance, used, and the plain reply). */
export async function offerCall(
  store: SupportStore,
  events: SupportEvents,
  thread: SupportThreadRecord,
  input: OfferCallInput & { plan: string; operatorUserId: string; now: Date },
): Promise<{ thread: SupportThreadRecord; message: SupportMessageRecord; call: SupportCallRecord }> {
  const { now } = input;
  const settings = await store.support.settings();
  let body: string;
  let call: { link: string | null; slots: Date[]; quoteMinor: number | null; quoteCurrency: string | null; exception: boolean };
  if (input.kind === 'onsite') {
    if (!Number.isInteger(input.quoteMinor) || input.quoteMinor < 0) invalid('The quote is a whole number of minor units', 'quoteMinor');
    if (!(SUPPORTED_CURRENCIES as readonly string[]).includes(input.quoteCurrency)) invalid('Unknown currency', 'quoteCurrency');
    const line = input.note?.trim() ? input.note.trim().slice(0, CALL_NOTE_MAX) : null;
    body = onsiteNoteBody(input.quoteMinor, input.quoteCurrency, line);
    call = { link: null, slots: [], quoteMinor: input.quoteMinor, quoteCurrency: input.quoteCurrency, exception: false };
  } else {
    if (input.kind === 'online' && !isBookingLink(input.link)) invalid('Use a Google appointment, Calendar or Meet link', 'link');
    const slots = input.kind === 'callback' ? checkedSlots(input.slots, now) : [];
    if (!input.exception) {
      const allowance = await callAllowanceFor(store, thread, input.plan, now);
      if (allowance.allowance === null || allowance.used >= allowance.allowance) {
        throw new ApiError('CALL_NOT_IN_PLAN', 'Calls aren’t included in this plan this quarter', { ...allowance, reply: CALL_NOT_IN_PLAN_REPLY[thread.locale] });
      }
    }
    body = input.kind === 'online' ? onlineOfferBody(input.link, thread.locale) : callbackOfferBody(slots, thread.locale, settings.timezone);
    call = { link: input.kind === 'online' ? input.link : null, slots, quoteMinor: null, quoteCurrency: null, exception: input.exception };
  }
  const reply = input.kind !== 'onsite';
  const result = await store.support.offerCall({
    threadId: thread.id,
    message: { authorKind: 'staff', authorUserId: input.operatorUserId, kind: reply ? 'reply' : 'note', body, draftUsed: false, createdAt: now },
    patch: reply ? staffReplyPatch(thread, now) : {},
    call: { kind: input.kind, ...call, offeredByUserId: input.operatorUserId, createdAt: now },
  });
  if (!result) throw new ApiError('NOT_FOUND', 'Not found');
  if (reply) await firstReplyCounted(store, events, thread, now);
  events.callOffered({ kind: input.kind, exception: call.exception });
  return result;
}

/** A call on this thread, or 404 (another thread's call looks exactly like none). */
export async function callOn(store: SupportStore, thread: SupportThreadRecord, callId: string): Promise<SupportCallRecord> {
  const call = await store.support.getCall(callId);
  if (!call || call.threadId !== thread.id) throw new ApiError('NOT_FOUND', 'Not found');
  return call;
}

/** Online: staff record the time the person booked (again, to correct it). */
export async function recordBooked(store: SupportStore, call: SupportCallRecord, slotAt: Date, now: Date): Promise<SupportCallRecord> {
  if (call.kind !== 'online') throw new ApiError('CONFLICT', 'Only an online call is booked by staff', { reason: 'not_online' });
  if (Number.isNaN(slotAt.getTime()) || slotAt.getTime() <= now.getTime()) invalid('The time must be ahead', 'slotAt');
  const updated = await store.support.updateCall(call.id, { status: 'booked', slotAt, remindedAt: null }, { at: now, from: ['offered', 'booked'] });
  if (!updated) throw new ApiError('CONFLICT', 'The call is no longer open', { reason: 'call_closed' });
  return updated;
}

/** The person's pick: one of the offered times and a phone number. The pick is the booking. */
export async function pickCall(store: SupportStore, events: SupportEvents, call: SupportCallRecord, input: { slotAt: Date; phone: string; now: Date }): Promise<SupportCallRecord> {
  const phone = phoneOf(input.phone);
  if (!phone) invalid('Enter the number with its country code', 'phone');
  if (call.kind !== 'callback' || call.status !== 'offered') throw new ApiError('CONFLICT', 'This call can no longer be picked', { reason: 'call_not_offered' });
  const slot = call.slots.find((s) => s.getTime() === input.slotAt.getTime());
  if (!slot) throw new ApiError('CONFLICT', 'Pick one of the offered times', { reason: 'slot_not_offered' });
  if (slot.getTime() <= input.now.getTime()) throw new ApiError('CONFLICT', 'That time has passed', { reason: 'slot_passed' });
  const updated = await store.support.updateCall(call.id, { status: 'booked', slotAt: slot, pickedAt: input.now, phone }, { at: input.now, from: ['offered'] });
  if (!updated) throw new ApiError('CONFLICT', 'This call can no longer be picked', { reason: 'call_not_offered' });
  events.callPicked({ kind: updated.kind });
  return updated;
}

/** Held, no show or cancelled: the call closes and the thread gets a staff note. */
export async function recordOutcome(
  store: SupportStore,
  events: SupportEvents,
  thread: SupportThreadRecord,
  call: SupportCallRecord,
  input: { outcome: SupportCallOutcome; note: string | null; operatorUserId: string; now: Date },
): Promise<SupportCallRecord> {
  const note = input.note?.trim() ? input.note.trim().slice(0, CALL_NOTE_MAX) : null;
  const updated = await store.support.updateCall(call.id, { status: input.outcome, outcomeNote: note }, { at: input.now, from: ['offered', 'booked'] });
  if (!updated) throw new ApiError('CONFLICT', 'The call is already closed', { reason: 'call_closed' });
  const written = await store.support.appendMessage({
    threadId: thread.id,
    message: { authorKind: 'staff', authorUserId: input.operatorUserId, kind: 'note', body: outcomeNoteBody(input.outcome, note), draftUsed: false, createdAt: input.now },
    patch: {},
  });
  if (!written) throw new ApiError('NOT_FOUND', 'Not found');
  events.callOutcome({ kind: updated.kind, outcome: input.outcome });
  return updated;
}

