import { allowanceOf, budgetLeft, classRefusal, type BudgetEvent, type BudgetState, type ClassRefusal, type MomentsBudgetConfig, type TipsLevel } from './budget.js';
import { CLASS_RANK, MOMENTS_CATALOG, type MomentEntry, type MomentsCatalog } from './catalog.js';
import { rhythmAllows, type Rhythm } from './learn.js';

/**
 * MUT-1224 (ADR-441, ADR-442): the arbiter, pure. Given the moments that are eligible now (`eligibility.ts` has dropped
 * the done and the ineligible), it returns at most one: highest class first, older first within a class (age = days
 * since first eligible, kept across calls, so a waiting moment rises), catalog order last. A moment is skipped when
 * switched off, not on this surface, past its expiry, or refused by its class rule (`budget.ts`).
 *
 *   entry other than app (widget, quick action, share, Siri, deep link)  → required only (the phone's session rule, here
 *                                                                          too so no client can get it wrong)
 *   slot launch                                                           → required only (a first-run ask waits for a pause)
 *   slot after_save                                                       → a celebration shows inside the save
 *                                                                          confirmation and spends nothing
 */
export const MOMENT_SLOTS = ['after_save', 'idle', 'launch'] as const;
export type MomentSlot = (typeof MOMENT_SLOTS)[number];
export const SESSION_ENTRIES = ['app', 'widget', 'quick_action', 'share', 'siri', 'deeplink', 'notification', 'mcp'] as const;
export type SessionEntry = (typeof SESSION_ENTRIES)[number];

export interface MomentCandidate {
  entry: MomentEntry;
  /** When it was first eligible (aging and expiry). */
  firstEligibleAt: Date;
}

export interface ChooseInput {
  candidates: readonly MomentCandidate[];
  /** Moment ids the operator switched off. */
  switchedOff: ReadonlySet<string>;
  /** MUT-1226: ids the client cannot render now (`exclude` on `next`). Skipped before anything else, with no ledger row. */
  excluded?: ReadonlySet<string>;
  events: readonly BudgetEvent[];
  config: MomentsBudgetConfig;
  tipsLevel: TipsLevel;
  surface: 'phone' | 'portal';
  slot: MomentSlot;
  entry: SessionEntry;
  now: Date;
  /** MUT-1232: holdout people get no discovery moments. False until then. */
  holdout?: boolean;
  /** MUT-1230's learned multiplier; 1 until then. */
  multiplier?: number;
  /** MUT-1230's learned rhythm: a month-end batcher is shown discovery moments in the last 5 days of the month only. Null = not shaped. */
  rhythm?: Rhythm | null;
  catalog?: MomentsCatalog;
}

export interface ChooseResult {
  moment: MomentEntry | null;
  /** Candidates past their expiry: the caller records a `suppressed` row (reason `expired`) for each. */
  expired: MomentEntry[];
  budget: BudgetState;
  allowance: { inApp: number; push: number; validUntil: string };
  /** Why each skipped candidate was skipped, for the logs and the tests. */
  skipped: Array<{ id: string; reason: ClassRefusal | 'switched_off' | 'surface' | 'entry' | 'slot' | 'holdout' | 'expired' | 'not_interrupting' | 'excluded' | 'rhythm' | 'done' }>;
}

const DAY_MS = 86_400_000;

/**
 * MUT-1696: moments that show once per person across devices. A `shown` or `answered` row for the id, on any channel
 * (the ledger's lookback covers their windows), ends it; a `suppressed` one (left before the second) does not.
 * The client detector names the candidate only while its window is open; this keeps a second device from showing it again.
 */
export const ONCE_MOMENTS: ReadonlySet<string> = new Set(['notice.pilot_recap', 'notice.pilot_starter']);

/**
 * MUT-1528: moments about the entry just saved. In the after_save slot they come before the others of their class
 * whatever the age (the invoice offer before the voice card); the rest wait for the next free slot.
 */
const AFTER_SAVE_FIRST: ReadonlySet<string> = new Set(['tip.issue_offer']);

export function chooseMoment(input: ChooseInput): ChooseResult {
  const catalog = input.catalog ?? MOMENTS_CATALOG;
  const budget = budgetLeft(input.events, input.config, input.now, input.multiplier ?? 1, catalog);
  const order = new Map(catalog.moments.map((m, i) => [m.id, i]));
  const skipped: ChooseResult['skipped'] = [];
  const expired: MomentEntry[] = [];
  const placement = input.slot === 'after_save' ? ('save_confirmation' as const) : null;

  const aboutSave = (id: string) => (input.slot === 'after_save' && AFTER_SAVE_FIRST.has(id) ? 0 : 1);
  const sorted = [...input.candidates].sort(
    (a, b) =>
      CLASS_RANK[a.entry.class] - CLASS_RANK[b.entry.class] ||
      aboutSave(a.entry.id) - aboutSave(b.entry.id) ||
      a.firstEligibleAt.getTime() - b.firstEligibleAt.getTime() ||
      (order.get(a.entry.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.entry.id) ?? Number.MAX_SAFE_INTEGER),
  );

  let moment: MomentEntry | null = null;
  for (const { entry, firstEligibleAt } of sorted) {
    const required = entry.class === 'required';
    let reason: ChooseResult['skipped'][number]['reason'] | null = null;
    if (input.excluded?.has(entry.id)) reason = 'excluded';
    else if (input.switchedOff.has(entry.id)) reason = 'switched_off';
    else if (ONCE_MOMENTS.has(entry.id) && input.events.some((e) => e.momentId === entry.id && (e.kind === 'shown' || e.kind === 'answered'))) reason = 'done';
    else if (!entry.surfaces.includes(input.surface)) reason = 'surface';
    else if (!entry.interrupting) reason = 'not_interrupting';
    else if (input.entry !== 'app' && !required) reason = 'entry';
    else if (input.slot === 'launch' && !required) reason = 'slot';
    else if (input.holdout && entry.class === 'discovery') reason = 'holdout';
    else if (!rhythmAllows(entry, input.rhythm ?? null, input.now)) reason = 'rhythm';
    else if (entry.expiryDays !== undefined && input.now.getTime() - firstEligibleAt.getTime() > entry.expiryDays * DAY_MS) {
      reason = 'expired';
      expired.push(entry);
    } else if (moment === null) {
      reason = classRefusal(entry, { events: input.events, budget, config: input.config, tipsLevel: input.tipsLevel, now: input.now, placement });
      if (reason === null) {
        moment = entry;
        continue;
      }
    } else continue;
    skipped.push({ id: entry.id, reason });
  }
  return { moment, expired, budget, allowance: allowanceOf(budget, input.now), skipped };
}
