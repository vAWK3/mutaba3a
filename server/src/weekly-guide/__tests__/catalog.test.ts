import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { UsedFeature } from '../../moments/ladder.js';
import { guidePath, guideTextOf, WEEKLY_GUIDE_ORDER } from '../catalog.js';
import { pickGuide } from '../pick.js';
import { isoWeekOf } from '../week.js';

/** MUT-2053 (ADR-745): the order, its copy of the guides' words, the pick and the week. */
const guideFile = (id: string) => JSON.parse(readFileSync(new URL(`../../../../src/content/guides/${id}.json`, import.meta.url), 'utf8')) as { id: string; title: object; lead: object };

describe('the weekly guide order', () => {
  it('names real guides, each guide and each feature once', () => {
    const ids = WEEKLY_GUIDE_ORDER.map((e) => e.guideId);
    for (const id of ids) expect(guideFile(id).id).toBe(id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(WEEKLY_GUIDE_ORDER.map((e) => e.usedWhen)).size).toBe(ids.length);
  });

  it('guide-text.json holds exactly the listed guides’ titles and leads (npx vitest run src/weekly-guide -u after a change)', async () => {
    const text = Object.fromEntries(WEEKLY_GUIDE_ORDER.map(({ guideId }) => [guideId, { title: guideFile(guideId).title, lead: guideFile(guideId).lead }]));
    await expect(`${JSON.stringify(text, null, 2)}\n`).toMatchFileSnapshot('../guide-text.json');
  });

  it('a guide’s words come in Arabic and English, and never in another language than asked', () => {
    for (const { guideId } of WEEKLY_GUIDE_ORDER) for (const locale of ['ar', 'en'] as const) expect(guideTextOf(guideId, locale), `${guideId} ${locale}`).not.toBeNull();
    expect(guideTextOf('scan-a-receipt', 'he')).toBeNull();
    expect(guidePath('scan-a-receipt')).toBe('/?guide=scan-a-receipt');
  });
});

describe('pickGuide', () => {
  const all = new Set<UsedFeature>(WEEKLY_GUIDE_ORDER.map((e) => e.usedWhen));
  const pick = (over: Partial<Parameters<typeof pickGuide>[0]> = {}) => pickGuide({ order: WEEKLY_GUIDE_ORDER, used: new Set(), sent: new Set(), available: all, locale: 'ar', ...over })?.guideId ?? null;

  it('is the first guide whose feature is neither used nor already sent', () => {
    expect(pick()).toBe('scan-a-receipt');
    expect(pick({ used: new Set(['scan', 'emailReceipts']) })).toBe('share-a-bank-text');
    expect(pick({ used: new Set(['scan', 'emailReceipts']), sent: new Set(['bankTexts']) })).toBe('issue-first-invoice');
  });

  it('passes over a feature that is off for the person, and a guide with no words in their language', () => {
    expect(pick({ available: new Set(['bankTexts', 'payments']) })).toBe('share-a-bank-text');
    // Neither scan-a-receipt nor share-a-bank-text is written in Hebrew.
    expect(pick({ locale: 'he', available: new Set(['scan', 'bankTexts', 'payments']) })).toBe('owed-and-payments');
  });

  it('is null once nothing is left', () => {
    expect(pick({ used: all })).toBeNull();
    expect(pick({ sent: all })).toBeNull();
  });
});

describe('isoWeekOf', () => {
  it('turns over on Monday by Israel’s clock, not UTC’s', () => {
    // Israel is UTC+2 in December: Saturday 23:30, Sunday 00:30 and Sunday 23:30 are one week, Monday 00:30 the next.
    expect(isoWeekOf(new Date('2026-12-26T21:30:00Z'))).toBe('2026-W52');
    expect(isoWeekOf(new Date('2026-12-26T22:30:00Z'))).toBe('2026-W52');
    expect(isoWeekOf(new Date('2026-12-27T21:30:00Z'))).toBe('2026-W52');
    expect(isoWeekOf(new Date('2026-12-27T22:30:00Z'))).toBe('2026-W53');
  });

  it('a week belongs to the year of its Thursday', () => {
    expect(isoWeekOf(new Date('2027-01-03T08:00:00Z'))).toBe('2026-W53');
    expect(isoWeekOf(new Date('2027-01-04T08:00:00Z'))).toBe('2027-W01');
    expect(isoWeekOf(new Date('2024-12-30T08:00:00Z'))).toBe('2025-W01');
  });
});
