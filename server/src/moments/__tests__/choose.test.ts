import { describe, expect, it } from 'vitest';
import { DEFAULT_MOMENTS_BUDGET, type BudgetEvent } from '../budget.js';
import { momentEntry } from '../catalog.js';
import { chooseMoment, type ChooseInput, type MomentCandidate } from '../choose.js';

/** MUT-1224 (ADR-441, ADR-442; AC1, AC3, AC4): the arbiter's order, aging, expiry, entry, slot and switches. */
const NOW = new Date('2026-12-04T12:00:00Z');
const DAY = 86_400_000;
const cand = (id: string, daysAgo = 0): MomentCandidate => ({ entry: momentEntry(id)!, firstEligibleAt: new Date(NOW.getTime() - daysAgo * DAY) });
const shown = (id: string, hoursAgo: number): BudgetEvent => {
  const entry = momentEntry(id)!;
  return { momentId: id, class: entry.class, kind: 'shown', channel: 'phone', interrupting: entry.interrupting, at: new Date(NOW.getTime() - hoursAgo * 3_600_000) };
};
const choose = (candidates: MomentCandidate[], extra: Partial<ChooseInput> = {}) =>
  chooseMoment({ candidates, switchedOff: new Set(), events: [], config: DEFAULT_MOMENTS_BUDGET, tipsLevel: 'normal', surface: 'phone', slot: 'idle', entry: 'app', now: NOW, ...extra });

describe('chooseMoment', () => {
  it('AC1: one moment, highest class first', () => {
    expect(choose([cand('tip.scan', 9), cand('ask.rhythm'), cand('consent.usage_analytics')]).moment?.id).toBe('consent.usage_analytics');
    expect(choose([cand('tip.scan', 9), cand('ask.rhythm')]).moment?.id).toBe('ask.rhythm');
  });

  it('AC1: older first within a class (aging by firstEligibleAt), catalog order on a tie', () => {
    expect(choose([cand('tip.scan', 1), cand('tip.bank_texts', 5)]).moment?.id).toBe('tip.bank_texts');
    expect(choose([cand('tip.bank_texts', 2), cand('tip.scan', 2)]).moment?.id).toBe('tip.scan');
  });

  it('MUT-1528: after a save the invoice offer comes before an older voice card; the voice card waits for another slot', () => {
    const candidates = [cand('tip.voice', 9), cand('tip.issue_offer', 1)];
    expect(choose(candidates, { slot: 'after_save' }).moment?.id).toBe('tip.issue_offer');
    expect(choose(candidates, { slot: 'idle' }).moment?.id).toBe('tip.voice');
    expect(choose([cand('tip.voice', 9)], { slot: 'after_save' }).moment?.id).toBe('tip.voice');
  });

  it('AC3: required comes with the budget spent; discovery does not; service is never refused by the week', () => {
    const events = [shown('ask.rhythm', 30), shown('ask.daily_checkin', 60)];
    expect(choose([cand('tip.scan')], { events }).moment).toBeNull();
    expect(choose([cand('ask.notifications')], { events }).moment?.id).toBe('ask.notifications');
    expect(choose([cand('gate.update_soft')], { events }).moment?.id).toBe('gate.update_soft');
    expect(choose([cand('gate.update_forced'), cand('tip.scan')], { events: [...events, shown('tip.scan', 1)] }).moment?.id).toBe('gate.update_forced');
  });

  it('a refused higher class gives way to the next one allowed', () => {
    const events = [shown('consent.usage_analytics', 50)];
    const result = choose([cand('consent.notifications_desk'), cand('ask.rhythm')], { events });
    expect(result.moment?.id).toBe('ask.rhythm');
    expect(result.skipped).toContainEqual({ id: 'consent.notifications_desk', reason: 'consent_week' });
  });

  it('AC4: entry other than app, and the launch slot, return only required moments', () => {
    for (const entry of ['widget', 'quick_action', 'share', 'siri', 'deeplink', 'notification'] as const) {
      expect(choose([cand('ask.rhythm'), cand('tip.scan')], { entry }).moment, entry).toBeNull();
      expect(choose([cand('ask.rhythm'), cand('gate.update_forced')], { entry }).moment?.id, entry).toBe('gate.update_forced');
    }
    expect(choose([cand('consent.usage_analytics')], { slot: 'launch' }).moment).toBeNull();
    expect(choose([cand('gate.terms')], { slot: 'launch' }).moment?.id).toBe('gate.terms');
  });

  it('MUT-1696: a pilot-end sheet shows once per person, on any device; leaving it unseen does not count', () => {
    for (const id of ['notice.pilot_recap', 'notice.pilot_starter']) {
      expect(choose([cand(id)]).moment?.id, id).toBe(id);
      expect(choose([cand(id)], { events: [{ ...shown(id, 2), channel: 'portal' }] }).skipped).toContainEqual({ id, reason: 'done' });
      expect(choose([cand(id)], { events: [{ ...shown(id, 2), kind: 'answered' }] }).moment, id).toBeNull();
      expect(choose([cand(id)], { events: [{ ...shown(id, 2), kind: 'suppressed' }] }).moment?.id, id).toBe(id);
    }
  });

  it('AC4/AC5: a switched-off moment never comes, whatever its class', () => {
    const result = choose([cand('gate.update_forced'), cand('tip.scan')], { switchedOff: new Set(['gate.update_forced', 'tip.scan']) });
    expect(result.moment).toBeNull();
    expect(result.skipped.map((s) => s.reason)).toEqual(['switched_off', 'switched_off']);
  });

  it('AC4: an expired moment never comes and is reported for a suppressed row', () => {
    const result = choose([cand('tip.scan', 46), cand('tip.bank_texts', 3)]);
    expect(result.moment?.id).toBe('tip.bank_texts');
    expect(result.expired.map((e) => e.id)).toEqual(['tip.scan']);
  });

  it('skips moments of the other surface and non-interrupting ones', () => {
    expect(choose([cand('notice.trial')], { surface: 'phone' }).moment).toBeNull();
    expect(choose([cand('notice.trial')], { surface: 'portal' }).moment?.id).toBe('notice.trial');
    expect(choose([cand('service.backoff_line')]).moment).toBeNull();
  });

  it('AC8: Tips off returns no discovery or commercial moment', () => {
    expect(choose([cand('tip.scan'), cand('ask.invite_accountant')], { tipsLevel: 'off' }).moment).toBeNull();
    expect(choose([cand('tip.scan'), cand('ask.rhythm')], { tipsLevel: 'off' }).moment?.id).toBe('ask.rhythm');
  });

  it('after_save: a celebration inside the save confirmation passes with the budget spent', () => {
    const events = [shown('ask.rhythm', 30), shown('ask.daily_checkin', 60)];
    expect(choose([cand('celebration.milestone')], { events, slot: 'after_save' }).moment?.id).toBe('celebration.milestone');
    expect(choose([cand('celebration.milestone')], { events, slot: 'idle' }).moment).toBeNull();
  });

  it('a holdout person gets no discovery moment (MUT-1232 hook)', () => {
    expect(choose([cand('tip.scan')], { holdout: true }).moment).toBeNull();
  });

  it('MUT-1226: an excluded id is skipped with no expiry or switch bookkeeping, and the next is chosen', () => {
    const result = choose([cand('tip.scan', 60), cand('consent.usage_analytics'), cand('ask.rhythm')], { excluded: new Set(['consent.usage_analytics', 'tip.scan']), switchedOff: new Set(['consent.usage_analytics']) });
    expect(result.moment?.id).toBe('ask.rhythm');
    expect(result.skipped).toContainEqual({ id: 'consent.usage_analytics', reason: 'excluded' });
    expect(result.skipped).toContainEqual({ id: 'tip.scan', reason: 'excluded' });
    expect(result.expired).toEqual([]);
  });

  it('MUT-1226: excluding a required moment skips it too (the client cannot render it)', () => {
    expect(choose([cand('gate.update_forced')], { excluded: new Set(['gate.update_forced']) }).moment).toBeNull();
  });
});
