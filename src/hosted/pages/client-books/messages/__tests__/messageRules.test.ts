import { describe, expect, it } from 'vitest';
import type { MessageRecipient, MessageVariable } from '../../../../api/client';
import { bodiesOf, channelCounts, channelsKey, earliestScheduleDay, fromDisplay, insertAt, jerusalemInstant, localesOffered, recipientsBucket, scheduleTimes, toDisplay, unreadBadge } from '../messageRules';

const labels: Record<MessageVariable, string> = {
  clientName: 'اسم العميل',
  businessName: 'اسم المصلحة',
  accountantName: 'اسم المحاسب',
  officeName: 'اسم المكتب',
  vatPeriod: 'فترة الضريبة',
  vatDueDate: 'موعد تقديم الضريبة',
};
const labelOf = (variable: MessageVariable) => labels[variable];

describe('the token display map', () => {
  it('shows tokens as bracketed labels and takes them back', () => {
    const tokens = 'مرحبا {{clientName}}، فترة {{vatPeriod}}.';
    const shown = toDisplay(tokens, labelOf);
    expect(shown).toBe('مرحبا [اسم العميل]، فترة [فترة الضريبة].');
    expect(fromDisplay(shown, labelOf)).toBe(tokens);
  });
  it('leaves an unknown token and an unknown bracket as typed', () => {
    expect(toDisplay('{{nope}} {{ clientName }}', labelOf)).toBe('{{nope}} [اسم العميل]');
    expect(fromDisplay('[ملاحظة] [اسم العميل]', labelOf)).toBe('[ملاحظة] {{clientName}}');
  });
});

describe('insertAt', () => {
  it('inserts at the caret and replaces a selection', () => {
    expect(insertAt('abcd', 2, 2, 'X')).toEqual({ text: 'abXcd', caret: 3 });
    expect(insertAt('abcd', 1, 3, 'X')).toEqual({ text: 'aXd', caret: 2 });
    expect(insertAt('ab', 9, 9, 'X')).toEqual({ text: 'abX', caret: 3 });
  });
});

describe('bodiesOf and localesOffered', () => {
  it('drops empty languages', () => {
    expect(bodiesOf({ ar: ' نص ', en: '', he: '  ' })).toEqual({ ar: 'نص' });
  });
  it('offers Hebrew only when the portal does', () => {
    expect(localesOffered(false)).toEqual(['ar', 'en']);
    expect(localesOffered(true)).toEqual(['ar', 'en', 'he']);
  });
});

describe('scheduling', () => {
  it('offers every half hour from 08:30 to 20:30 and nothing else', () => {
    const times = scheduleTimes();
    expect(times[0]).toBe('08:30');
    expect(times.at(-1)).toBe('20:30');
    expect(times).toHaveLength(25);
    expect(times).not.toContain('21:00');
    expect(times).not.toContain('08:00');
  });
  it('reads a day and time as Jerusalem time, winter and summer', () => {
    expect(jerusalemInstant('2026-12-04', '09:00')).toBe('2026-12-04T07:00:00.000Z');
    expect(jerusalemInstant('2026-07-04', '09:00')).toBe('2026-07-04T06:00:00.000Z');
  });
  it('starts Schedule tomorrow, Jerusalem time', () => {
    expect(earliestScheduleDay(new Date('2026-12-03T10:00:00Z'))).toBe('2026-12-04');
    expect(earliestScheduleDay(new Date('2026-12-03T22:30:00Z'))).toBe('2026-12-05');
  });
});

describe('counts for the send', () => {
  const recipient = (channels: MessageRecipient['channels']): MessageRecipient => ({ profileId: String(channels), name: 'x', locale: 'ar', missing: [], channels, excluded: null });
  it('buckets the recipients', () => {
    expect([1, 5, 6, 20, 21, 50, 51].map(recipientsBucket)).toEqual(['up_to_5', 'up_to_5', 'up_to_20', 'up_to_20', 'up_to_50', 'up_to_50', 'over_50']);
  });
  it('names the channels and counts each', () => {
    const list = [recipient(['app', 'push']), recipient(['app', 'email']), recipient(['app', 'push'])];
    expect(channelsKey(list)).toBe('app_push_email');
    expect(channelsKey([recipient(['app'])])).toBe('app');
    expect(channelCounts(list)).toEqual({ app: 3, push: 2, email: 1 });
  });
});

describe('unreadBadge (MUT-1818)', () => {
  it('shows nothing at 0, the number up to 99 and 99+ beyond', () => {
    expect(unreadBadge(0)).toBeNull();
    expect(unreadBadge(3)).toBe('3');
    expect(unreadBadge(99)).toBe('99');
    expect(unreadBadge(100)).toBe('99+');
  });
});
