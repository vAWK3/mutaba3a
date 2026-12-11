import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { promptPolicy } from '../policy.js';
import { MOMENTS_CATALOG } from '../../moments/catalog.js';
import { ladderFromCatalog, type LadderFacts, type UsedFeature } from '../../moments/ladder.js';
import { eligibleFeaturePrompts, FEATURE_CATALOG, featureKey, type FeatureFacts, FEATURE_PROMPT_GAP_DAYS, lastFeaturePromptAt, nextFeaturePrompt, type FeaturePromptInput } from '../feature-catalog.js';

/** MUT-611 (ADR-384): every rule of the one feature prompt, on the pure function. */
const NOW = new Date('2026-11-06T09:00:00.000Z');
const DAY = 86_400_000;
const FACTS = { missingReceipts: 0, handEntered: 0, sharedIn: 0, periodReviewedOnPhone: false, businessProfiles: 0 };
const input = (over: Omit<Partial<FeaturePromptInput>, 'facts'> & { facts?: Partial<FeatureFacts> } = {}): FeaturePromptInput => ({
  surface: 'portal',
  tipsOn: true,
  stored: null,
  now: NOW,
  cardSteps: [],
  steps: [],
  ...over,
  facts: { ...FACTS, ...over.facts },
});
const stopped = (daysAgo: number) => ({ timesShown: 1, hiddenUntil: null, lastAnswer: 'stop', stoppedAt: new Date(NOW.getTime() - daysAgo * DAY).toISOString() });

describe('nextFeaturePrompt', () => {
  it('scan: 5 expenses without a receipt, on the portal and the phone; 4 is not enough', () => {
    expect(nextFeaturePrompt(input({ facts: { missingReceipts: 5 } }))).toEqual({ id: 'scan', key: 'feature.scan', guideId: 'attach-a-receipt-on-the-portal' });
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { missingReceipts: 9 } }))?.id).toBe('scan');
    expect(nextFeaturePrompt(input({ facts: { missingReceipts: 4 } }))).toBeNull();
  });

  it('Show me how: each surface gets only the guide it has (MUT-1522)', () => {
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { missingReceipts: 5 } }))?.guideId).toBe('scan-a-receipt');
    expect(nextFeaturePrompt(input({ surface: 'portal', facts: { missingReceipts: 5 } }))?.guideId).toBe('attach-a-receipt-on-the-portal');
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { handEntered: 3 } }))?.guideId).toBe('share-a-bank-text');
    expect(nextFeaturePrompt(input({ surface: 'phone', facts: { periodReviewedOnPhone: true } }))?.guideId).toBe('use-mtb3a-on-the-web');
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
  it('lists the tips that have copy, in priority order (MUT-1209 adds six)', () => {
    expect(FEATURE_CATALOG.map((e) => e.id)).toEqual(['scan', 'bankTexts', 'portal', 'widgets', 'malafat', 'coOwners', 'taxAuthority', 'claude', 'invoicing']);
  });

  it('MUT-1209: the six new tips name their moment, surfaces and guide', () => {
    const of = (id: string) => FEATURE_CATALOG.find((e) => e.id === id);
    expect(of('widgets')).toMatchObject({ momentId: 'tip.widgets', surfaces: ['phone'], guides: {}, momentsOnly: true });
    expect(of('malafat')).toMatchObject({ momentId: 'tip.malafat', surfaces: ['portal', 'phone'], guides: {}, momentsOnly: true });
    expect(of('coOwners')).toMatchObject({ momentId: 'tip.co_owners', surfaces: ['portal', 'phone'], guides: { portal: 'add-a-co-owner' }, momentsOnly: true });
    expect(of('taxAuthority')).toMatchObject({ momentId: 'tip.tax_authority', surfaces: ['portal', 'phone'], guides: { portal: 'tax-authority', phone: 'tax-authority' }, momentsOnly: true });
    expect(of('claude')).toMatchObject({ momentId: 'tip.claude', surfaces: ['portal', 'phone'], guides: { portal: 'connect-claude' }, momentsOnly: true });
    expect(of('invoicing')).toMatchObject({ momentId: 'tip.invoicing', surfaces: ['portal', 'phone'], guides: { portal: 'issue-first-invoice', phone: 'issue-first-invoice' }, momentsOnly: true });
    expect(featureKey('coOwners')).toBe('feature.co-owners');
    expect(featureKey('taxAuthority')).toBe('feature.tax-authority');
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

/** MUT-1209: the six catalog tips come only through the moments engine (the ladder), each on its own trigger. */
describe('the six catalog tips (MUT-1209)', () => {
  const UNLOCKED: LadderFacts = { entries: 50, phoneEntries: 50, periodsClosed: 3, vatPeriodDueInDays: null };
  const ids = (over: Omit<Partial<FeaturePromptInput>, 'facts'> & { facts?: Partial<FeatureFacts>; used?: UsedFeature[]; only?: string } = {}) => {
    const { used, only, ...rest } = over;
    const rungs = ladderFromCatalog(MOMENTS_CATALOG).filter((r) => only === undefined || r.id === only);
    return eligibleFeaturePrompts({ ...input(rest), ladder: { rungs, facts: UNLOCKED, used: new Set(used ?? []) } }).map((p) => p.id);
  };
  const BUSINESS = { businessProfiles: 1 };
  const ISSUING_READY = [{ id: 'invoicing', done: true }] as const;

  it('never through the legacy prompt (old apps know three ids), even when every trigger holds', () => {
    const steps = [{ id: 'invoicing', done: true }, { id: 'tax_authority', done: false }, { id: 'claude', done: false }] as const;
    for (const surface of ['phone', 'portal'] as const) {
      const stored = { 'feature.scan': stopped(400), 'feature.bank-texts': stopped(400), 'feature.portal': stopped(400) };
      expect(nextFeaturePrompt(input({ surface, stored, steps: [...steps], ownerInvites: true, facts: BUSINESS }))).toBeNull();
    }
  });

  it('widgets: phone only, until a widget, quick action or Siri entry exists', () => {
    expect(ids({ surface: 'phone', only: 'tip.widgets' })).toEqual(['widgets']);
    expect(ids({ surface: 'phone', only: 'tip.widgets', used: ['widgets'] })).toEqual([]);
    expect(ids({ surface: 'portal', only: 'tip.widgets' })).toEqual([]);
  });

  it('malafat: an owned business profile, until a Malafat link exists', () => {
    expect(ids({ only: 'tip.malafat', facts: BUSINESS })).toEqual(['malafat']);
    expect(ids({ only: 'tip.malafat' })).toEqual([]);
    expect(ids({ only: 'tip.malafat', facts: BUSINESS, used: ['malafat'] })).toEqual([]);
  });

  it('coOwners: an owned business profile with co-owner invites on, until a co-owner or an invite exists', () => {
    expect(ids({ only: 'tip.co_owners', facts: BUSINESS, ownerInvites: true })).toEqual(['coOwners']);
    expect(ids({ only: 'tip.co_owners', facts: BUSINESS, ownerInvites: false })).toEqual([]);
    expect(ids({ only: 'tip.co_owners', ownerInvites: true })).toEqual([]);
    expect(ids({ only: 'tip.co_owners', facts: BUSINESS, ownerInvites: true, used: ['coOwners'] })).toEqual([]);
  });

  it('taxAuthority: the Get started Tax Authority step is offered and not done, and the card is not showing it', () => {
    const steps = [{ id: 'tax_authority', done: false }] as const;
    expect(ids({ only: 'tip.tax_authority', steps: [...steps] })).toEqual(['taxAuthority']);
    expect(ids({ only: 'tip.tax_authority', steps: [] })).toEqual([]);
    expect(ids({ only: 'tip.tax_authority', steps: [{ id: 'tax_authority', done: true }] })).toEqual([]);
    expect(ids({ only: 'tip.tax_authority', steps: [...steps], cardSteps: [...steps] })).toEqual([]);
    expect(ids({ only: 'tip.tax_authority', steps: [...steps], used: ['taxAuthority'] })).toEqual([]);
  });

  it('claude: agent access is on and no agent is connected, and the card is not showing the step', () => {
    const steps = [{ id: 'claude', done: false }] as const;
    expect(ids({ only: 'tip.claude', steps: [...steps] })).toEqual(['claude']);
    expect(ids({ only: 'tip.claude', steps: [] })).toEqual([]);
    expect(ids({ only: 'tip.claude', steps: [{ id: 'claude', done: true }] })).toEqual([]);
    expect(ids({ only: 'tip.claude', steps: [...steps], cardSteps: [...steps] })).toEqual([]);
    expect(ids({ only: 'tip.claude', steps: [...steps], used: ['claude'] })).toEqual([]);
  });

  it('invoicing: a profile is set up to issue and nothing was issued yet', () => {
    expect(ids({ only: 'tip.invoicing', steps: [...ISSUING_READY] })).toEqual(['invoicing']);
    expect(ids({ only: 'tip.invoicing', steps: [{ id: 'invoicing', done: false }] })).toEqual([]);
    expect(ids({ only: 'tip.invoicing', steps: [] })).toEqual([]);
    expect(ids({ only: 'tip.invoicing', steps: [...ISSUING_READY], used: ['invoicing'] })).toEqual([]);
  });

  it('the ladder offers one at a time, in catalog order', () => {
    expect(ids({ surface: 'portal', facts: BUSINESS, ownerInvites: true, steps: [...ISSUING_READY, { id: 'claude', done: false }] })).toEqual(['malafat']);
    expect(ids({ surface: 'portal', facts: BUSINESS, ownerInvites: true, steps: [...ISSUING_READY], used: ['malafat', 'coOwners'] })).toEqual(['invoicing']);
  });
});
