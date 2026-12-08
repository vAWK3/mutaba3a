import { describe, expect, it } from 'vitest';
import { mergeReminderPrefs, resolveReminderPrefs } from '../../reminders/prefs.js';

/** MUT-1224 (AC8): reminderPrefs.tipsLevel and the legacy `tips` switch, both ways. */
describe('Tips level', () => {
  it('reads a legacy row: tips false is off, true or absent is normal, with no write', () => {
    expect(resolveReminderPrefs({ tips: false })).toMatchObject({ tips: false, tipsLevel: 'off' });
    expect(resolveReminderPrefs({ tips: true })).toMatchObject({ tips: true, tipsLevel: 'normal' });
    expect(resolveReminderPrefs(null)).toMatchObject({ tips: true, tipsLevel: 'normal' });
    expect(resolveReminderPrefs({ tips: true, tipsLevel: 'nonsense' })).toMatchObject({ tipsLevel: 'normal' });
  });

  it('a stored level wins over the legacy switch, and tips mirrors it', () => {
    expect(resolveReminderPrefs({ tips: true, tipsLevel: 'fewer' })).toMatchObject({ tips: true, tipsLevel: 'fewer' });
    expect(resolveReminderPrefs({ tips: true, tipsLevel: 'off' })).toMatchObject({ tips: false, tipsLevel: 'off' });
  });

  it('an old app writing tips: true keeps the level unless off; false is off; tipsLevel wins over tips', () => {
    expect(resolveReminderPrefs(mergeReminderPrefs({ tipsLevel: 'more' }, { tips: true }))).toMatchObject({ tipsLevel: 'more', tips: true });
    expect(resolveReminderPrefs(mergeReminderPrefs({ tipsLevel: 'off', tips: false }, { tips: true }))).toMatchObject({ tipsLevel: 'normal', tips: true });
    expect(resolveReminderPrefs(mergeReminderPrefs({ tipsLevel: 'more' }, { tips: false }))).toMatchObject({ tipsLevel: 'off', tips: false });
    expect(resolveReminderPrefs(mergeReminderPrefs({}, { tips: false, tipsLevel: 'fewer' }))).toMatchObject({ tipsLevel: 'fewer', tips: true });
  });

  it('stores both keys, so an old app reading tips sees the level', () => {
    expect(mergeReminderPrefs({ dailyCheckin: { push: true } }, { tipsLevel: 'off' })).toMatchObject({ tips: false, tipsLevel: 'off', dailyCheckin: { push: true } });
  });
});
