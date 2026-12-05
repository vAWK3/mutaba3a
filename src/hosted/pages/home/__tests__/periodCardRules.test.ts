import { describe, it, expect } from 'vitest';
import type { PeriodStatus } from '../../../data/periodStatusQueries';
import { periodCardOf, rhythmAskDue } from '../periodCardRules';

const NOW = new Date('2026-11-02T08:00:00Z');
const period = (over: Record<string, unknown> = {}) => ({
  key: '2026-B5', kind: 'BIMONTHLY' as const, year: 2026, firstMonth: 9, lastMonth: 10, start: '2026-09-01', end: '2026-10-31', dueDate: '2026-11-15',
  state: null, note: null, askedCount: 0, missingCount: null, counts: { expenses: 41, withReceipt: 38, toFile: 3 }, ...over,
});
const status = (previous: unknown, current: unknown = null, extra: Record<string, unknown> = {}): PeriodStatus =>
  ({
    profileId: 'p', rhythm: { kind: 'BIMONTHLY', setBy: 'OWNER', recordsDueDay: 15, effectiveKind: 'BIMONTHLY', editable: true }, period: { previous, current }, counts: { unsorted: 0, receiptsToReview: 0, overdueClients: 0 },
    countsAsOf: NOW.toISOString(), accountant: { state: 'active' }, prompts: { rhythm: { due: true }, inviteAccountant: { due: true } }, schedulesReminders: true, reminderDefaults: { slot: 'morning', caps: { perDay: 1, perWeek: 2 }, flags: { reminders: true, dailyCheckin: true } }, ...extra,
  }) as unknown as PeriodStatus;
const card = (s: PeriodStatus | null, today = '2026-11-02') => periodCardOf(s, today, NOW, 'en');

describe('periodCardOf (MUT-604)', () => {
  it('shows nothing without a period block (Personal, no rhythm)', () => {
    expect(card(null)).toBeNull();
    expect(card(status(null, null, { period: null }))).toBeNull();
  });
  it('an ended period with receipts left is "ended"; with none left, "complete"', () => {
    expect(card(status(period()))?.state).toBe('ended');
    expect(card(status(period({ counts: { expenses: 41, withReceipt: 41, toFile: 0 } })))?.state).toBe('complete');
  });
  it('maps the record states: sent, confirmed (30 days), the accountant asks', () => {
    expect(card(status(period({ state: 'CLIENT_DONE' })))?.state).toBe('sent');
    expect(card(status(period({ state: 'MORE_NEEDED', askedCount: 3, note: 'n' })))).toMatchObject({ state: 'asks', askedCount: 3 });
    expect(card(status(period({ state: 'CONFIRMED' })))?.state).toBe('confirmed');
    expect(card(status(period({ state: 'CONFIRMED' })), '2026-12-02')).toBeNull();
  });
  it('shows the current period only when it closes within 5 days, and never offers Send for it', () => {
    const current = period({ key: '2026-B6', firstMonth: 11, lastMonth: 12, start: '2026-11-01', end: '2026-12-31' });
    expect(card(status(null, current), '2026-12-20')).toBeNull();
    const closing = card(status(null, current), '2026-12-27');
    expect(closing).toMatchObject({ state: 'closing', canSend: false });
  });
  it('offers Send once the period is recorded (state known), as it is or complete; not once sent', () => {
    expect(card(status(period()))?.canSend).toBe(false);
    expect(card(status(period({ state: 'OPEN' })))?.canSend).toBe(true);
    expect(card(status(period({ state: 'CLIENT_DONE' })))?.canSend).toBe(false);
  });
  it('turns stale after 48 hours', () => {
    expect(card(status(period({ state: 'OPEN' }), null, { countsAsOf: '2026-10-29T08:00:00Z' }))?.stale).toBe(true);
    expect(card(status(period({ state: 'OPEN' })))?.stale).toBe(false);
  });
  it('asks the rhythm only where it is unset, editable and due', () => {
    const unset = { kind: null, setBy: null, recordsDueDay: 15, effectiveKind: 'NONE', editable: true };
    expect(rhythmAskDue(status(null, null, { rhythm: unset }))).toBe(true);
    expect(rhythmAskDue(status(null, null, { rhythm: { ...unset, editable: false } }))).toBe(false);
    expect(rhythmAskDue(status(null))).toBe(false);
    expect(rhythmAskDue(null)).toBe(false);
  });
});
