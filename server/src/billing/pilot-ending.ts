import { daysBetween, todayIn } from '../dates.js';
import { pilotDay } from '../email/templates/pilot-end-copy.js';
import type { CalendarDay } from '../email/ports.js';
import type { EntitlementGrantRecord, LedgerStore, PilotEndCandidate, PilotEndNoticeStage, UserLocale } from '../repositories/ports.js';
import { PILOT_GRACE_DAYS, PILOT_TIMEZONE, pilotGraceEndsAtOf, pilotLastDayOf, pilotStageOf } from './pilot-end.js';
import { pilotRecapHeadline, seriesGrantOf } from './pilot-end-job.js';
import { pilotRecipientsOf } from './pilot-recipients.js';
import { payingNow } from './pilot.js';
import { planOfTier } from './plans.js';

/**
 * MUT-1108 (epic MUT-1101, ADR-388): the operator's Pilot ending list. Every pilot tester whose pilot ends within 30
 * days or is in its 7-day grace, with the stage the mail series has reached, whether they pay, the recap's headline
 * (the same numbers as the mails and GET /v1/billing), last sign-in, co-owners, and a `wa.me` link with a short message in
 * their language. Sorted by the end date, soonest first (a pilot in its grace has ended, so it leads); paid testers last.
 */
export type PilotEndingState = 'running' | 'grace';

export interface PilotEndingRow {
  userId: string;
  email: string;
  displayName: string;
  locale: UserLocale;
  cohort: string;
  plan: 'solo' | 'business' | 'firm';
  state: PilotEndingState;
  endsAt: string;
  graceEndsAt: string;
  /** Running: whole local days to the last day (0 on it). Grace: days of grace left, counting today (7 on the first day). */
  daysLeft: number;
  /** The stage the pilot is in now (d30 … end, or grace). */
  stage: string;
  /** The latest stage mailed to the creator; null when none yet. */
  mailReached: PilotEndNoticeStage | null;
  /** The creator's mail for the current stage was `capped` or `failed` and waits for the next run (so Basel can write himself). */
  mailPending: 'capped' | 'failed' | null;
  paid: boolean;
  recap: { transactions: number; allocationNumbers: number; minutesSaved: number } | null;
  lastSignInAt: string | null;
  coOwners: Array<{ userId: string; displayName: string; email: string }>;
  phone: string | null;
  /** `https://wa.me/<digits>?text=…` when the phone is international (+ or 00), else null. */
  whatsapp: string | null;
  /** The short message in the tester's language (copied by the operator, edited before sending). */
  message: string;
}

/** Candidates: the pilot ends within 30 days, or ended within the grace (plus the last grace day's margin). */
export const PILOT_ENDING_AHEAD_DAYS = 31;
export const PILOT_ENDING_BEHIND_DAYS = PILOT_GRACE_DAYS + 2;
const DAY_MS = 24 * 60 * 60 * 1000;
const STAGE_ORDER: readonly PilotEndNoticeStage[] = ['d30', 'd14', 'd7', 'd1', 'end', 'grace_over'];

/** International digits for wa.me: "+972 52-123-4567" or "00972…" → "972521234567"; anything else (a local number) → null. */
export function whatsappDigits(phone: string | null): string | null {
  if (!phone) return null;
  const compact = phone.replace(/[\s().-]/g, '');
  const match = /^(?:\+|00)(\d{8,15})$/.exec(compact);
  return match ? match[1]! : null;
}

function dayOf(iso: string): CalendarDay {
  return { year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)), day: Number(iso.slice(8, 10)) };
}

/** The short message the operator copies: the date, what they recorded, the link. In grace it names the day Starter starts. */
export function pilotEndingMessage(input: { locale: UserLocale; displayName: string; state: PilotEndingState; endsOn: CalendarDay; starterOn: CalendarDay; recap: PilotEndingRow['recap']; link: string }): string {
  const { locale, state, recap } = input;
  const first = input.displayName.trim().split(/\s+/)[0] ?? '';
  const date = pilotDay(state === 'grace' ? input.starterOn : input.endsOn, locale);
  const tx = recap?.transactions ?? 0;
  const alloc = recap?.allocationNumbers ?? 0;
  if (locale === 'ar') {
    const done = tx > 0 || alloc > 0 ? ` سجّلت ${[tx > 0 ? `${tx} حركة` : '', alloc > 0 ? `${alloc} رقم تخصيص` : ''].filter(Boolean).join(' و')}.` : '';
    return state === 'grace' ? `مرحبًا ${first}، انتهت تجربة متابعة، والبداية من ${date}.${done} ${input.link}` : `مرحبًا ${first}، تنتهي تجربة متابعة يوم ${date}.${done} ${input.link}`;
  }
  if (locale === 'he') {
    const done = tx > 0 || alloc > 0 ? ` רשמת ${[tx > 0 ? `${tx} תנועות` : '', alloc > 0 ? `${alloc} מספרי הקצאה` : ''].filter(Boolean).join(' ו-')}.` : '';
    return state === 'grace' ? `שלום ${first}, הפיילוט של MTB3A הסתיים, ומסלול התחלה מ${date}.${done} ${input.link}` : `שלום ${first}, הפיילוט של MTB3A מסתיים ב${date}.${done} ${input.link}`;
  }
  const done = tx > 0 || alloc > 0 ? ` You recorded ${[tx > 0 ? `${tx} transactions` : '', alloc > 0 ? `${alloc} allocation numbers` : ''].filter(Boolean).join(' and ')}.` : '';
  return state === 'grace' ? `Hi ${first}, your MTB3A pilot has ended. Starter from ${date}.${done} ${input.link}` : `Hi ${first}, your MTB3A pilot ends ${date}.${done} ${input.link}`;
}

export interface PilotEndingOptions {
  store: LedgerStore;
  now: Date;
  /** The portal origin the message's link points at. */
  origin: string;
}

export async function pilotEndingRows({ store, now, origin }: PilotEndingOptions): Promise<PilotEndingRow[]> {
  const candidates = await store.billing.pilotEndCandidates({ endsAfter: new Date(now.getTime() - PILOT_ENDING_BEHIND_DAYS * DAY_MS), endsUpTo: new Date(now.getTime() + PILOT_ENDING_AHEAD_DAYS * DAY_MS) });
  const rows: PilotEndingRow[] = [];
  for (const creator of candidates) {
    const row = await rowOf(store, now, origin, creator);
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => Number(a.paid) - Number(b.paid) || a.endsAt.localeCompare(b.endsAt) || a.email.localeCompare(b.email));
}

async function rowOf(store: LedgerStore, now: Date, origin: string, creator: PilotEndCandidate): Promise<PilotEndingRow | null> {
  const grant: EntitlementGrantRecord | null = seriesGrantOf(creator.grants);
  if (!grant) return null;
  const endsAt = grant.expiresAt!;
  const stage = pilotStageOf({ createdAt: grant.createdAt, endsAt }, now);
  const lastDay = pilotLastDayOf(endsAt);
  // Within 30 days of the end, or in the grace: never earlier, never after it.
  if (now < endsAt && daysBetween(todayIn(PILOT_TIMEZONE, now), lastDay) > 30) return null;
  if (now >= pilotGraceEndsAtOf(endsAt)) return null;
  const state: PilotEndingState = now >= endsAt ? 'grace' : 'running';
  const graceEndsAt = pilotGraceEndsAtOf(endsAt);
  const facts = await store.billing.factsFor({ ownerUserIds: [creator.userId], organizationIds: [] });
  const paid = payingNow(facts.subscriptions.filter((s) => s.userId === creator.userId), now);
  const recipients = await pilotRecipientsOf(store, creator.userId);
  const coOwners = await Promise.all(
    recipients.filter((r) => r.role === 'co-owner').map(async (r) => {
      const u = (await store.users.getById(r.userId))!;
      return { userId: u.id, displayName: u.displayName, email: u.email };
    }),
  );
  const user = (await store.users.getById(creator.userId))!;
  const notices = (await store.billing.pilotEndNoticesOf([creator.userId])).filter((n) => n.grantId === grant.id && n.channel === 'MAIL');
  const sent = notices.filter((n) => n.outcome === 'sent').map((n) => n.stage);
  const mailReached = [...STAGE_ORDER].reverse().find((s) => sent.includes(s)) ?? null;
  const current = stage === null || stage === 'grace' || stage === 'grace_over' ? null : (stage as PilotEndNoticeStage);
  const pending = current ? notices.find((n) => n.stage === current && (n.outcome === 'capped' || n.outcome === 'failed')) : undefined;
  const recap = await pilotRecapHeadline(store, now, creator, grant);
  const graceLastDay = todayIn(PILOT_TIMEZONE, new Date(graceEndsAt.getTime() - 1));
  const daysLeft = state === 'running' ? daysBetween(todayIn(PILOT_TIMEZONE, now), lastDay) : daysBetween(todayIn(PILOT_TIMEZONE, now), graceLastDay) + 1;
  const link = `${origin.replace(/\/+$/, '')}/?billing=true&pilot_mail=operator`;
  const digits = whatsappDigits(user.phone);
  const message = pilotEndingMessage({
    locale: user.locale,
    displayName: user.displayName,
    state,
    endsOn: dayOf(lastDay),
    starterOn: dayOf(todayIn(PILOT_TIMEZONE, new Date(graceEndsAt.getTime() + 1000))),
    recap,
    link,
  });
  const plan = planOfTier(grant.tier === 'ACCOUNTANT' ? 'STARTER' : grant.tier);
  return {
    userId: creator.userId,
    email: user.email,
    displayName: user.displayName,
    locale: user.locale,
    cohort: grant.cohort ?? '',
    plan: plan === 'business' || plan === 'firm' ? plan : 'solo',
    state,
    endsAt: endsAt.toISOString(),
    graceEndsAt: graceEndsAt.toISOString(),
    daysLeft,
    stage: stage ?? 'd30',
    mailReached,
    mailPending: pending ? (pending.outcome as 'capped' | 'failed') : null,
    paid,
    recap,
    lastSignInAt: user.lastSignInAt?.toISOString() ?? null,
    coOwners,
    phone: user.phone,
    whatsapp: digits ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null,
    message,
  };
}
