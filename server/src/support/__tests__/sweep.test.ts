import { describe, expect, it } from 'vitest';
import { renderPush } from '../../push/messages.js';
import { localClockOf } from '../clock.js';
import type { SupportThreadRecord } from '../records.js';
import { defaultSupportSettings } from '../settings.js';
import { nudgeStageOf, retentionCutoff } from '../sweep.js';

/**
 * MUT-1374 (plan D12): the sweep's selection is pure, with `now` injected. Defaults: Monday to Friday, 09:00-17:00
 * Asia/Jerusalem (UTC+2). A P2 thread opened Monday 2026-12-07 10:00 local is due Tuesday 10:00 (08:00Z); due soon under
 * 120 working minutes left, from Monday 16:01 local.
 */
const S = defaultSupportSettings();
const at = (iso: string) => new Date(iso);
const thread = (over: Partial<SupportThreadRecord> = {}): SupportThreadRecord => ({
  id: 't1', userId: 'u1', organizationId: null, requesterEmail: null, locale: 'en', category: 'other', priority: 'P2', status: 'open', outcome: null, ownerId: null, channel: 'web', context: null,
  replyBy: at('2026-12-08T08:00:00Z'), firstReplyAt: null, lastMessageAt: at('2026-12-07T08:00:00Z'), personSeenAt: null, nudgedAt: null, lateNudgedAt: null, incidentLink: null, replyTokenHash: null, unverifiedSender: false, closedAt: null,
  createdAt: at('2026-12-07T08:00:00Z'), updatedAt: at('2026-12-07T08:00:00Z'), ...over,
});

describe('nudgeStageOf (AC 4)', () => {
  it('is quiet while on time, nudges at due soon, then at late', () => {
    expect(nudgeStageOf(thread(), at('2026-12-07T12:00:00Z'), S)).toBeNull();
    expect(nudgeStageOf(thread(), at('2026-12-07T14:00:00Z'), S)).toBeNull(); // Monday 16:00 local: exactly 120 working minutes left
    expect(nudgeStageOf(thread(), at('2026-12-07T14:01:00Z'), S)).toBe('due_soon');
    expect(nudgeStageOf(thread(), at('2026-12-08T08:00:00Z'), S)).toBe('late');
  });

  it('never nudges a stage twice, and a late thread is not nudged due soon', () => {
    expect(nudgeStageOf(thread({ nudgedAt: at('2026-12-07T14:05:00Z') }), at('2026-12-08T07:00:00Z'), S)).toBeNull();
    expect(nudgeStageOf(thread({ nudgedAt: at('2026-12-07T14:05:00Z') }), at('2026-12-08T08:00:00Z'), S)).toBe('late');
    expect(nudgeStageOf(thread({ nudgedAt: at('2026-12-07T14:05:00Z'), lateNudgedAt: at('2026-12-08T08:00:00Z') }), at('2026-12-09T08:00:00Z'), S)).toBeNull();
  });

  it('leaves threads waiting on the person and closed ones alone', () => {
    expect(nudgeStageOf(thread({ status: 'waiting_on_person' }), at('2026-12-09T08:00:00Z'), S)).toBeNull();
    expect(nudgeStageOf(thread({ status: 'closed' }), at('2026-12-09T08:00:00Z'), S)).toBeNull();
  });

  it('counts working time: due soon starts later across a weekend', () => {
    // Friday 15:00 local P2 thread due Monday 15:00 (13:00Z). Saturday is not working time.
    const t = thread({ replyBy: at('2026-12-14T13:00:00Z') });
    expect(nudgeStageOf(t, at('2026-12-12T10:00:00Z'), S)).toBeNull(); // Saturday noon: 6h left in working time
    expect(nudgeStageOf(t, at('2026-12-14T11:30:00Z'), S)).toBe('due_soon'); // Monday 13:30 local: 90 minutes left
  });
});

describe('retentionCutoff (AC 5)', () => {
  it('is the retention months before now', () => {
    expect(retentionCutoff(at('2026-10-27T09:00:00Z'), 24).toISOString()).toBe('2024-10-27T09:00:00.000Z');
    expect(retentionCutoff(at('2026-10-27T09:00:00Z'), 36).toISOString()).toBe('2023-10-27T09:00:00.000Z');
  });
});

describe('localClockOf', () => {
  it('reads the zone in 24-hour time, winter and summer', () => {
    expect(localClockOf(at('2026-12-09T12:30:00Z'), 'Asia/Jerusalem')).toEqual({ day: { year: 2026, month: 12, day: 9 }, time: '14:30' });
    expect(localClockOf(at('2026-07-09T12:30:00Z'), 'Asia/Jerusalem')).toEqual({ day: { year: 2026, month: 7, day: 9 }, time: '15:30' });
    expect(localClockOf(at('2026-12-09T22:05:00Z'), 'Asia/Jerusalem')).toEqual({ day: { year: 2026, month: 12, day: 10 }, time: '00:05' });
  });
});

describe('support pushes carry no message text (AC 10)', () => {
  it.each(['ar', 'en', 'he'] as const)('support_alert and support_reply say the stage and the category only in %s', (locale) => {
    for (const stage of [0, 1, 2, 5]) {
      const copy = renderPush('support_alert', { stage, category: 3 }, locale);
      expect(copy.title.length).toBeGreaterThan(3);
      expect(copy.body.length).toBeGreaterThan(1);
    }
    expect(renderPush('support_reply', { category: 4 }, locale).body.length).toBeGreaterThan(1);
  });

  it('English words', () => {
    expect(renderPush('support_alert', { stage: 0, category: 0 }, 'en')).toEqual({ title: 'New P1 message', body: 'Sign-in' });
    expect(renderPush('support_alert', { stage: 2, category: 3 }, 'en')).toEqual({ title: 'Reply late', body: 'Security' });
    expect(renderPush('support_reply', { category: 4 }, 'en')).toEqual({ title: 'Reply from MTB3A support', body: 'How to' });
  });
});
