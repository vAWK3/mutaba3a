import { describe, expect, it } from 'vitest';
import { IL_COLLECTIONS } from '../../jurisdictions/il/collections.js';
import { isQuiet, nextStep, stageReached, type EngineSequence, type SentStep } from '../engine.js';
import { levelOf, mergePolicy, stagesProblem } from '../policy.js';
import { sentStepsOf } from '../sequences.js';
import type { CollectionLevel } from '../records.js';
import type { CustomerReminderLogRecord } from '../../repositories/ports.js';

/**
 * MUT-2322 (plan T1): the collection engine is pure: the next step from the sequence, the policy, today's overdue facts
 * and the steps already sent. Israel's defaults: friendly +3, firm +10, final +21 (pay within 7), pre-legal +35 (30),
 * at least 7 days between steps.
 */
const policy = mergePolicy(IL_COLLECTIONS, null);
const active = (over: Partial<EngineSequence> = {}): EngineSequence => ({ state: 'ACTIVE', anchorOn: '2026-10-15', promisedOn: null, ...over });
const late = { oldestDueOn: '2026-10-15' };
const step = (input: { sequence?: EngineSequence; sent?: SentStep[]; today: string; overdue?: { oldestDueOn: string | null }; level?: CollectionLevel }) =>
  nextStep({ sequence: input.sequence ?? active(), policy, level: input.level ?? 'ESCALATE', overdue: input.overdue ?? late, sent: input.sent ?? [], today: input.today });

describe('nextStep (MUT-2322)', () => {
  it.each([
    ['before the friendly day: friendly, not yet due', '2026-10-17', [], { stage: 'friendly', dueOn: '2026-10-18', due: false, deadlineOn: null }],
    ['on the friendly day', '2026-10-18', [], { stage: 'friendly', dueOn: '2026-10-18', due: true, deadlineOn: null }],
    ['friendly sent on its day: firm at anchor + 10', '2026-10-25', [{ stage: 'friendly', on: '2026-10-18' }], { stage: 'firm', dueOn: '2026-10-25', due: true, deadlineOn: null }],
    ['firm sent late: final waits 7 days after it', '2026-11-05', [{ stage: 'friendly', on: '2026-10-18' }, { stage: 'firm', on: '2026-11-01' }], { stage: 'final', dueOn: '2026-11-08', due: false, deadlineOn: '2026-11-15' }],
    ['final names its pay-by day from the day it goes out', '2026-11-10', [{ stage: 'friendly', on: '2026-10-18' }, { stage: 'firm', on: '2026-10-25' }], { stage: 'final', dueOn: '2026-11-05', due: true, deadlineOn: '2026-11-17' }],
    ['pre-legal: 30 days to pay', '2026-11-19', [{ stage: 'friendly', on: '2026-10-18' }, { stage: 'firm', on: '2026-10-25' }, { stage: 'final', on: '2026-11-05' }], { stage: 'prelegal', dueOn: '2026-11-19', due: true, deadlineOn: '2026-12-19' }],
  ] as const)('%s', (_name, today, sent, expected) => {
    expect(step({ today, sent: [...sent] })).toEqual(expected);
  });

  it('every stage sent: nothing left; a sent stage never comes back, and a later one passes the earlier ones', () => {
    const all: SentStep[] = ['friendly', 'firm', 'final', 'prelegal'].map((stage, i) => ({ stage: stage as SentStep['stage'], on: `2026-10-${18 + i}` }));
    expect(step({ today: '2026-12-31', sent: all })).toBeNull();
    // A firm step sent first (a person chose it): friendly is never offered after it.
    expect(step({ today: '2026-11-30', sent: [{ stage: 'firm', on: '2026-10-25' }] })?.stage).toBe('final');
    expect(stageReached([{ stage: 'final', on: '2026-11-01' }, { stage: 'friendly', on: '2026-10-18' }])).toBe('final');
    expect(stageReached([])).toBeNull();
  });

  it('a paused or ended sequence has no step', () => {
    expect(step({ today: '2026-11-30', sequence: active({ state: 'PAUSED' }) })).toBeNull();
    expect(step({ today: '2026-11-30', sequence: active({ state: 'ENDED' }) })).toBeNull();
  });

  it('a lapsed promise counts again from the promised day (the sweep moves the anchor there)', () => {
    // Friendly sent 10-18; the customer promised 11-20; the sweep resumed with anchorOn = 11-20: firm at 11-30.
    expect(step({ today: '2026-11-25', sent: [{ stage: 'friendly', on: '2026-10-18' }], sequence: active({ anchorOn: '2026-11-20' }) })).toEqual({ stage: 'firm', dueOn: '2026-11-30', due: false, deadlineOn: null });
    // A promise still held on an active sequence (a person resumed early) keeps the step after it.
    expect(step({ today: '2026-11-25', sequence: active({ promisedOn: '2026-12-01' }) })?.dueOn).toBe('2026-12-02');
  });

  it('partial payment keeps the step; full payment, a credit or a write-off (nothing overdue) ends it', () => {
    expect(step({ today: '2026-10-20', overdue: { oldestDueOn: '2026-10-15' } })?.stage).toBe('friendly');
    expect(step({ today: '2026-10-20', overdue: { oldestDueOn: null } })).toBeNull();
  });

  it('a profile’s own stages: only those, in their order; the defaults otherwise', () => {
    const own = mergePolicy(IL_COLLECTIONS, { organizationId: 'o', stages: [{ key: 'firm', offsetDays: 5, deadlineDays: null }, { key: 'prelegal', offsetDays: 40, deadlineDays: 14 }], autoStart: false, minDaysBetweenSteps: 3, caseMinDaysOverdue: null, caseMinAmount: null, caseMinAttempts: null, defaultLevel: null, version: 2, updatedAt: new Date(), updatedByUserId: null });
    const next = (sent: SentStep[], today: string) => nextStep({ sequence: active(), policy: own, level: 'ESCALATE', overdue: late, sent, today });
    expect(next([], '2026-10-20')).toMatchObject({ stage: 'firm', dueOn: '2026-10-20' });
    expect(next([{ stage: 'firm', on: '2026-10-20' }], '2026-11-24')).toMatchObject({ stage: 'prelegal', dueOn: '2026-11-24', deadlineOn: '2026-12-08' });
  });
});

describe('the customer’s level (MUT-2338)', () => {
  const friendlyAndFirm: SentStep[] = [{ stage: 'friendly', on: '2026-10-18' }, { stage: 'firm', on: '2026-10-25' }];

  it('the customer’s own level, else the policy’s (Israel: reminders only; a profile’s row wins over the pack)', () => {
    expect(levelOf(null, policy)).toEqual({ level: 'REMINDERS', levelSource: 'default' });
    expect(levelOf('ESCALATE', policy)).toEqual({ level: 'ESCALATE', levelSource: 'customer' });
    expect(levelOf(null, { defaultLevel: 'ESCALATE' })).toEqual({ level: 'ESCALATE', levelSource: 'default' });
  });

  it('reminders only stops after firm', () => {
    expect(step({ today: '2026-10-18', level: 'REMINDERS' })).toMatchObject({ stage: 'friendly', due: true });
    expect(step({ today: '2026-10-25', level: 'REMINDERS', sent: friendlyAndFirm.slice(0, 1) })).toMatchObject({ stage: 'firm', due: true });
    expect(step({ today: '2026-12-31', level: 'REMINDERS', sent: friendlyAndFirm })).toBeNull();
  });

  it('lowered mid-run: nothing further; raised after friendly and firm: final at the anchor offset, at least 7 days after the last', () => {
    expect(step({ today: '2026-12-31', level: 'REMINDERS', sent: [...friendlyAndFirm, { stage: 'final', on: '2026-11-05' }] })).toBeNull();
    expect(step({ today: '2026-10-27', level: 'ESCALATE', sent: friendlyAndFirm })).toMatchObject({ stage: 'final', dueOn: '2026-11-05', due: false });
    expect(step({ today: '2026-12-31', level: 'ESCALATE', sent: friendlyAndFirm })).toMatchObject({ stage: 'final', due: true });
  });
});

describe('the profile’s day of a sent step (MUT-2322)', () => {
  const row = (at: string, stage: SentStep['stage'] | null): CustomerReminderLogRecord => ({ id: 'r', organizationId: 'o', customerId: 'c', currency: 'ILS', receivableIds: [], channel: 'WHATSAPP', messageLanguage: 'ar', remindedAt: new Date(at), remindedByUserId: null, sequenceId: stage ? 's' : null, stage, registered: null });

  it('a send at 23:30 UTC is the next day in Jerusalem; rows that were no step are left out', () => {
    expect(sentStepsOf([row('2026-10-17T22:30:00Z', 'friendly'), row('2026-10-20T08:00:00Z', null)], 'Asia/Jerusalem')).toEqual([{ stage: 'friendly', on: '2026-10-18' }]);
    expect(sentStepsOf([row('2026-10-17T22:30:00Z', 'friendly')], 'UTC')).toEqual([{ stage: 'friendly', on: '2026-10-17' }]);
  });
});

describe('quiet hours (MUT-2322)', () => {
  const quiet = (iso: string) => isQuiet(IL_COLLECTIONS.quietHours, 'Asia/Jerusalem', new Date(iso));
  it('nights, Friday afternoon and Saturday are quiet in the profile’s zone', () => {
    expect(quiet('2026-11-04T19:30:00Z')).toBe(true); // Wednesday 21:30
    expect(quiet('2026-11-05T05:30:00Z')).toBe(true); // Thursday 07:30
    expect(quiet('2026-11-05T09:00:00Z')).toBe(false); // Thursday 11:00
    expect(quiet('2026-11-06T13:30:00Z')).toBe(false); // Friday 15:30
    expect(quiet('2026-11-06T14:30:00Z')).toBe(true); // Friday 16:30
    expect(quiet('2026-11-07T10:00:00Z')).toBe(true); // Saturday noon
    expect(quiet('2026-11-08T07:00:00Z')).toBe(false); // Sunday 09:00
  });
});

describe('a profile’s own stages are checked (MUT-2322)', () => {
  it('at least one, each once, in order, offsets rising', () => {
    expect(stagesProblem([])).toMatch(/at least one/);
    expect(stagesProblem([{ key: 'firm', offsetDays: 5, deadlineDays: null }, { key: 'friendly', offsetDays: 9, deadlineDays: null }])).toMatch(/order/);
    expect(stagesProblem([{ key: 'friendly', offsetDays: 5, deadlineDays: null }, { key: 'firm', offsetDays: 5, deadlineDays: null }])).toMatch(/later/);
    expect(stagesProblem(IL_COLLECTIONS.stages)).toBeNull();
  });
});
