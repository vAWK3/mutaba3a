import { addDays, type IsoDate } from '../dates.js';
import { localClock } from '../reminders/local-time.js';
import { COLLECTION_STAGES, stagesForLevel, type CollectionLevel, type CollectionSequenceState, type CollectionStage, type CollectionStageRule } from './records.js';
import type { QuietHoursRule } from './rules.js';

/**
 * MUT-2322 (epic MUT-2321, plan T1): the collection engine, pure. A step is never stored: it is what the sequence, the
 * policy, today's overdue facts and the steps already sent (the reminder log) say is next. Nothing is queued, so
 * nothing can be sent by the server.
 */

export interface EngineSequence {
  state: CollectionSequenceState;
  anchorOn: IsoDate;
  promisedOn: IsoDate | null;
}

export interface EnginePolicy {
  stages: readonly CollectionStageRule[];
  minDaysBetweenSteps: number;
}

/** A step already sent: its stage and the profile's day it was sent on. */
export interface SentStep {
  stage: CollectionStage;
  on: IsoDate;
}

export interface NextStep {
  stage: CollectionStage;
  /** The first day the step is due (it may be sent earlier). */
  dueOn: IsoDate;
  /** The pay-by day the message names, counted from the day it would go out (today, or `dueOn` if later); null for stages without one. */
  deadlineOn: IsoDate | null;
  /** `dueOn` is today or earlier. */
  due: boolean;
}

const maxDate = (...dates: (IsoDate | null)[]): IsoDate => dates.filter((d): d is IsoDate => d !== null).reduce((a, b) => (b > a ? b : a));

const stageIndex = (stage: CollectionStage) => COLLECTION_STAGES.indexOf(stage);

/** The furthest stage sent so far (by the stages' fixed order), or null. */
export function stageReached(sent: readonly SentStep[]): CollectionStage | null {
  let best: CollectionStage | null = null;
  for (const s of sent) if (best === null || stageIndex(s.stage) > stageIndex(best)) best = s.stage;
  return best;
}

/**
 * The next step of a sequence, or null: not ACTIVE, nothing overdue (the customer paid, was credited or written off),
 * or every stage of the customer's level sent (MUT-2338). A stage once sent never comes back, and a later stage sent passes the earlier ones. Its day is
 * the latest of: the anchor plus the stage's offset, the previous step plus the spacing, and the day after a promise.
 */
export function nextStep(input: { sequence: EngineSequence; policy: EnginePolicy; level: CollectionLevel; overdue: { oldestDueOn: IsoDate | null }; sent: readonly SentStep[]; today: IsoDate }): NextStep | null {
  const { sequence, policy, overdue, sent, today } = input;
  if (sequence.state !== 'ACTIVE' || overdue.oldestDueOn === null) return null;
  const reached = stageReached(sent);
  const next = stagesForLevel(input.level, policy.stages).find((s) => reached === null || stageIndex(s.key) > stageIndex(reached));
  if (!next) return null;
  const lastSentOn = sent.length > 0 ? sent.map((s) => s.on).reduce((a, b) => (b > a ? b : a)) : null;
  const dueOn = maxDate(addDays(sequence.anchorOn, next.offsetDays), lastSentOn === null ? null : addDays(lastSentOn, policy.minDaysBetweenSteps), sequence.promisedOn === null ? null : addDays(sequence.promisedOn, 1));
  const goesOutOn = maxDate(today, dueOn);
  return { stage: next.key, dueOn, deadlineOn: next.deadlineDays === null ? null : addDays(goesOutOn, next.deadlineDays), due: dueOn <= today };
}

/** Whether `at` falls in the policy's quiet hours in the profile's zone: a draft then says so, and the client asks first. */
export function isQuiet(rule: QuietHoursRule, timezone: string, at: Date): boolean {
  const { minutes, weekday } = localClock(timezone, at);
  if (minutes >= rule.nightFromMinutes || minutes < rule.nightToMinutes) return true;
  return rule.restDays.some((d) => d.weekday === weekday && minutes >= d.fromMinutes && minutes < d.toMinutes);
}
