import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { promptPolicy } from '../policy.js';
import { FEATURE_CATALOG, featureKey, type FeatureFacts, FEATURE_PROMPT_GAP_DAYS, lastFeaturePromptAt, nextFeaturePrompt, type FeaturePromptInput } from '../feature-catalog.js';

/** MUT-611 (ADR-384): every rule of the one feature prompt, on the pure function. */
const NOW = new Date('2026-11-06T09:00:00.000Z');
const DAY = 86_400_000;
const FACTS = { missingReceipts: 0, handEntered: 0, sharedIn: 0, periodReviewedOnPhone: false };
const input = (over: Omit<Partial<FeaturePromptInput>, 'facts'> & { facts?: Partial<FeatureFacts> } = {}): FeaturePromptInput => ({
  surface: 'portal',
  tipsOn: true,
  stored: null,
  now: NOW,
  cardSteps: [],
  ...over,
  facts: { ...FACTS, ...over.facts },
});
const stopped = (daysAgo: number) => ({ timesShown: 1, hiddenUntil: null, lastAnswer: 'stop', stoppedAt: new Date(NOW.getTime() - daysAgo * DAY).toISOString() });

describe('nextFeaturePrompt', () => {
  it('scan: 5 expenses without a receipt, on the portal and the phone; 4 is not enough', () => {
    expect(nextFeaturePrompt(input({ facts: { missingReceipts: 5 } }))).toEqual({ id: 'scan', key: 'feature.scan', guideId: null });
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { missingReceipts: 9 } }))?.id).toBe('scan');
    expect(nextFeaturePrompt(input({ facts: { missingReceipts: 4 } }))).toBeNull();
  });

  it('Show me how: each surface gets only the guide it has (MUT-1522)', () => {
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { missingReceipts: 5 } }))?.guideId).toBe('scan-a-receipt');
    expect(nextFeaturePrompt(input({ surface: 'portal', facts: { missingReceipts: 5 } }))?.guideId).toBeNull();
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { handEntered: 3 } }))?.guideId).toBe('share-a-bank-text');
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { periodReviewedOnPhone: true } }))?.guideId).toBeNull();
  });

  it('scan: never while the Get started card shows the scan step; once the step is done or the card gone, it can', () => {
    const facts = { missingReceipts: 6 };
    expect(nextFeaturePrompt(input({ facts, cardSteps: [{ id: 'expense', done: true }, { id: 'scan', done: false }] }))).toBeNull();
    expect(nextFeaturePrompt(input({ facts, cardSteps: [{ id: 'expense', done: false }, { id: 'scan', done: true }] }))?.id).toBe('scan');
    expect(nextFeaturePrompt(input({ facts, cardSteps: [] }))?.id).toBe('scan');
  });

  it('bankTexts: phone only, 3 typed in by hand and none shared in', () => {
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { handEntered: 3 } }))?.id).toBe('bankTexts');
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { handEntered: 2 } }))).toBeNull();
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { handEntered: 8, sharedIn: 1 } }))).toBeNull();
    expect(nextFeaturePrompt(input({ surface: 'portal', facts: { handEntered: 8 } }))).toBeNull();
  });

  it('portal: shown on the phone when the phone reports a period reviewed there, never on the portal', () => {
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { periodReviewedOnPhone: true } }))?.id).toBe('portal');
    expect(nextFeaturePrompt(input({ surface: 'phone' }))).toBeNull();
    expect(nextFeaturePrompt(input({ surface: 'portal', facts: { periodReviewedOnPhone: true } }))).toBeNull();
  });

  it('the first eligible in catalog order wins', () => {
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { missingReceipts: 5, handEntered: 3, periodReviewedOnPhone: true } }))?.id).toBe('scan');
    const stored = { 'feature.scan': stopped(30) };
    expect(nextFeaturePrompt(input({ surface: 'phone', stored, facts: { missingReceipts: 5, handEntered: 3, periodReviewedOnPhone: true } }))?.id).toBe('bankTexts');
  });

  it('the Tips switch off gives nothing', () => {
    expect(nextFeaturePrompt(input({ tipsOn: false, facts: { missingReceipts: 50 } }))).toBeNull();
  });

  it('a prompt that was answered (accept or stop) never shows again', () => {
    expect(nextFeaturePrompt(input({ stored: { 'feature.scan': stopped(400) }, facts: { missingReceipts: 50 } }))).toBeNull();
  });

  it('Later hides it 30 days, and at most 3 answers', () => {
    const later = (daysAgo: number, timesShown = 1) => ({ timesShown, hiddenUntil: new Date(NOW.getTime() + (30 - daysAgo) * DAY).toISOString(), lastAnswer: 'later', stoppedAt: null });
    expect(nextFeaturePrompt(input({ stored: { 'feature.scan': later(20) }, facts: { missingReceipts: 5 } }))).toBeNull();
    expect(nextFeaturePrompt(input({ stored: { 'feature.scan': later(31) }, facts: { missingReceipts: 5 } }))?.id).toBe('scan');
    expect(nextFeaturePrompt(input({ stored: { 'feature.scan': { ...later(31, 3) } }, facts: { missingReceipts: 5 } }))).toBeNull();
  });

  it(`at most one prompt every ${FEATURE_PROMPT_GAP_DAYS} days across feature keys, from a stop or from a Later`, () => {
    const facts = { missingReceipts: 5, handEntered: 3 };
    expect(nextFeaturePrompt(input({ surface: 'phone', stored: { 'feature.portal': stopped(13) }, facts }))).toBeNull();
    expect(nextFeaturePrompt(input({ surface: 'phone', stored: { 'feature.portal': stopped(14) }, facts }))?.id).toBe('scan');
    const laterToday = { timesShown: 1, hiddenUntil: new Date(NOW.getTime() + 30 * DAY).toISOString(), lastAnswer: 'later', stoppedAt: null };
    expect(nextFeaturePrompt(input({ surface: 'phone', stored: { 'feature.bank-texts': laterToday }, facts }))).toBeNull();
    // other keys (a notifications ask) do not count against the gap
    expect(nextFeaturePrompt(input({ stored: { notifications: stopped(1) }, facts }))?.id).toBe('scan');
  });

  it('lastFeaturePromptAt reads the newest feature answer and ignores other keys and malformed state', () => {
    expect(lastFeaturePromptAt(null)).toBeNull();
    expect(lastFeaturePromptAt({ notifications: stopped(1), 'feature.scan': 'nonsense' })).toBeNull();
    expect(lastFeaturePromptAt({ 'feature.scan': stopped(20), 'feature.portal': stopped(5) })?.getTime()).toBe(NOW.getTime() - 5 * DAY);
  });
});

describe('feature keys', () => {
  it('every catalog id has a key the policy table takes', () => {
    for (const entry of FEATURE_CATALOG) expect(promptPolicy(featureKey(entry.id))).not.toBeNull();
    expect(featureKey('bankTexts')).toBe('feature.bank-texts');
  });
});

describe('FEATURE_CATALOG', () => {
  it('lists the three tips that have copy, in priority order', () => {
    expect(FEATURE_CATALOG.map((e) => e.id)).toEqual(['scan', 'bankTexts', 'portal']);
  });

  it('every linked guide is a guide file (src/content/guides/<id>.json) shown on the surface it is linked for', () => {
    for (const entry of FEATURE_CATALOG) {
      for (const [surface, id] of Object.entries(entry.guides)) {
        expect(entry.surfaces).toContain(surface);
        const guide = JSON.parse(readFileSync(resolve(__dirname, `../../../../src/content/guides/${id}.json`), 'utf8')) as { surfaces: string[] };
        expect(guide.surfaces, `${entry.id} → ${id} on ${surface}`).toContain(surface);
      }
    }
  });
});
