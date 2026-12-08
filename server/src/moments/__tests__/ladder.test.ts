import { describe, expect, it } from 'vitest';
import { MOMENTS_CATALOG, momentsCatalogProblems } from '../catalog.js';
import catalogFile from '../catalog.json' with { type: 'json' };
import { ladderFromCatalog, nextOnLadder, parseCondition, resolveLadder, rungUnlocked, type Ladder, type LadderFacts, type UsedFeature } from '../ladder.js';
import { ladderOf as ladderOfSettings, momentsSettingsFrom } from '../settings.js';

/** MUT-1229 (epic MUT-1222): the feature ladder, pure. */
const NONE: LadderFacts = { entries: 0, phoneEntries: 0, periodsClosed: 0, vatPeriodDueInDays: null };
const facts = (over: Partial<LadderFacts> = {}): LadderFacts => ({ ...NONE, ...over });
const used = (...features: UsedFeature[]) => new Set<UsedFeature>(features);
const ladder = ladderFromCatalog(MOMENTS_CATALOG);
const LADDER: Ladder = [
  { id: 'tip.scan', after: ['entries>=5'], usedWhen: 'scan' },
  { id: 'tip.widgets', after: ['phoneEntries>=10'], usedWhen: 'widgets' },
  { id: 'tip.portal', after: ['periodsClosed>=1'], usedWhen: 'portal' },
  { id: 'tip.accountant', after: ['vatPeriodDueInDays<=14'], usedWhen: 'accountantAccess' },
];

describe('the catalog ladder', () => {
  it('sits on the feature tips, in the order catalog.json lists them', () => {
    expect(ladder.map((r) => r.id)).toEqual(['tip.scan', 'tip.bank_texts', 'tip.portal', 'tip.widgets', 'tip.malafat', 'tip.co_owners', 'tip.tax_authority', 'tip.claude', 'tip.invoicing']);
    expect(ladder[0]).toEqual({ id: 'tip.scan', after: ['entries>=5'], usedWhen: 'scan' });
  });

  it('MUT-1209: the six catalog tips each wait for their prerequisite and stop once their feature is used', () => {
    const rung = (id: string) => ladder.find((r) => r.id === id)!;
    expect(rung('tip.widgets')).toEqual({ id: 'tip.widgets', after: ['phoneEntries>=3'], usedWhen: 'widgets' });
    for (const [id, feature] of [['tip.malafat', 'malafat'], ['tip.co_owners', 'coOwners'], ['tip.tax_authority', 'taxAuthority'], ['tip.invoicing', 'invoicing']] as const) {
      expect(rung(id)).toEqual({ id, after: ['entries>=5'], usedWhen: feature });
      expect(nextOnLadder(facts({ entries: 4 }), [rung(id)], used())).toBeNull();
      expect(nextOnLadder(facts({ entries: 5 }), [rung(id)], used())).toBe(id);
      expect(nextOnLadder(facts({ entries: 50 }), [rung(id)], used(feature))).toBeNull();
    }
    expect(rung('tip.claude')).toEqual({ id: 'tip.claude', after: ['periodsClosed>=1'], usedWhen: 'claude' });
    expect(nextOnLadder(facts({ periodsClosed: 1 }), [rung('tip.claude')], used('claude'))).toBeNull();
  });

  it('only a discovery moment may carry one, and a prerequisite must be well formed', () => {
    const raw = JSON.parse(JSON.stringify(catalogFile)) as { moments: Array<Record<string, unknown>> };
    raw.moments.find((m) => m.id === 'push.daily_checkin')!.ladder = { after: [] };
    expect(momentsCatalogProblems(raw).some((p) => p.includes('push.daily_checkin') && p.includes('feature ladder'))).toBe(true);
    raw.moments.find((m) => m.id === 'push.daily_checkin')!.ladder = undefined;
    raw.moments.find((m) => m.id === 'tip.scan')!.ladder = { after: ['entries>five'] };
    expect(momentsCatalogProblems(raw).some((p) => p.includes('after') && p.includes('prerequisite'))).toBe(true);
  });
});

describe('parseCondition', () => {
  it('reads <fact>>=<n> and <fact><=<n> and nothing else', () => {
    expect(parseCondition('entries>=5')).toEqual({ fact: 'entries', op: '>=', value: 5 });
    expect(parseCondition('vatPeriodDueInDays<=14')).toEqual({ fact: 'vatPeriodDueInDays', op: '<=', value: 14 });
    for (const bad of ['entries>5', 'entries>=', 'friends>=2', 'entries >= 5', '', 'entries>=-1']) expect(parseCondition(bad), bad).toBeNull();
  });
});

describe('nextOnLadder', () => {
  it('AC1: a rung whose prerequisites are not met never comes', () => {
    expect(nextOnLadder(facts({ entries: 4 }), LADDER, used())).toBeNull();
    expect(nextOnLadder(facts({ entries: 5 }), LADDER, used())).toBe('tip.scan');
    expect(nextOnLadder(facts({ phoneEntries: 9 }), LADDER, used())).toBeNull();
    expect(nextOnLadder(facts({ phoneEntries: 10 }), LADDER, used())).toBe('tip.widgets');
    expect(nextOnLadder(facts({ periodsClosed: 0 }), LADDER, used())).toBeNull();
  });

  it('a null fact (no VAT period) never satisfies a prerequisite on it; a nearer date does', () => {
    expect(nextOnLadder(facts({ vatPeriodDueInDays: null }), LADDER, used())).toBeNull();
    expect(nextOnLadder(facts({ vatPeriodDueInDays: 15 }), LADDER, used())).toBeNull();
    expect(nextOnLadder(facts({ vatPeriodDueInDays: 14 }), LADDER, used())).toBe('tip.accountant');
    expect(nextOnLadder(facts({ vatPeriodDueInDays: 0 }), LADDER, used())).toBe('tip.accountant');
  });

  it('AC2: a feature the person already uses never comes, and the next unlocked one does', () => {
    const all = facts({ entries: 50, phoneEntries: 50, periodsClosed: 2, vatPeriodDueInDays: 3 });
    expect(nextOnLadder(all, LADDER, used())).toBe('tip.scan');
    expect(nextOnLadder(all, LADDER, used('scan'))).toBe('tip.widgets');
    expect(nextOnLadder(all, LADDER, used('scan', 'widgets'))).toBe('tip.portal');
    expect(nextOnLadder(all, LADDER, used('scan', 'widgets', 'portal'))).toBe('tip.accountant');
    expect(nextOnLadder(all, LADDER, used('scan', 'widgets', 'portal', 'accountantAccess'))).toBeNull();
  });

  it('order: the first unlocked rung wins, a locked one is skipped, not waited for', () => {
    expect(nextOnLadder(facts({ entries: 9, periodsClosed: 1 }), LADDER, used())).toBe('tip.scan');
    expect(nextOnLadder(facts({ periodsClosed: 1, phoneEntries: 12 }), LADDER, used())).toBe('tip.widgets');
    expect(nextOnLadder(facts({ periodsClosed: 1 }), LADDER, used())).toBe('tip.portal');
  });

  it('`among` limits it to moments that are otherwise eligible', () => {
    const all = facts({ entries: 50, periodsClosed: 1 });
    expect(nextOnLadder(all, LADDER, used(), new Set(['tip.portal']))).toBe('tip.portal');
    expect(nextOnLadder(all, LADDER, used(), new Set())).toBeNull();
  });

  it('a rung with no prerequisites and no usedWhen is always unlocked', () => {
    expect(rungUnlocked({ id: 'x', after: [], usedWhen: null }, NONE)).toBe(true);
    expect(nextOnLadder(NONE, [{ id: 'x', after: [], usedWhen: null }], used('scan'))).toBe('x');
  });
});

describe('resolveLadder (MOMENTS_LADDER_OVERRIDE)', () => {
  it('no override is the catalog ladder', () => {
    for (const none of [undefined, null, '', '  ']) expect(resolveLadder(MOMENTS_CATALOG, none)).toEqual({ ladder, problem: null });
  });

  it('order puts the listed rungs first; the rest follow in catalog order', () => {
    const { ladder: reordered, problem } = resolveLadder(MOMENTS_CATALOG, JSON.stringify({ order: ['tip.portal'] }));
    expect(problem).toBeNull();
    expect(reordered.map((r) => r.id)).toEqual(['tip.portal', 'tip.scan', 'tip.bank_texts', 'tip.widgets', 'tip.malafat', 'tip.co_owners', 'tip.tax_authority', 'tip.claude', 'tip.invoicing']);
  });

  it('rungs replace a rung’s prerequisites and usedWhen, and leave the others alone', () => {
    const { ladder: changed, problem } = resolveLadder(MOMENTS_CATALOG, JSON.stringify({ rungs: { 'tip.scan': { after: ['entries>=8', 'periodsClosed>=1'] }, 'tip.portal': { usedWhen: null } } }));
    expect(problem).toBeNull();
    expect(changed.find((r) => r.id === 'tip.scan')).toEqual({ id: 'tip.scan', after: ['entries>=8', 'periodsClosed>=1'], usedWhen: 'scan' });
    expect(changed.find((r) => r.id === 'tip.portal')).toEqual({ id: 'tip.portal', after: ['periodsClosed>=1'], usedWhen: null });
    expect(changed.find((r) => r.id === 'tip.bank_texts')).toEqual(ladder.find((r) => r.id === 'tip.bank_texts'));
  });

  it('AC3: the override changes what comes next without any release', () => {
    const f = facts({ entries: 6, periodsClosed: 1 });
    expect(nextOnLadder(f, ladder, used())).toBe('tip.scan');
    const { ladder: changed } = resolveLadder(MOMENTS_CATALOG, JSON.stringify({ order: ['tip.portal'], rungs: { 'tip.scan': { after: ['entries>=8'] } } }));
    expect(nextOnLadder(f, changed, used())).toBe('tip.portal');
  });

  it.each([
    ['not JSON', '{order:'],
    ['an array', '[]'],
    ['an unknown key', JSON.stringify({ sort: [] })],
    ['an unknown rung in order', JSON.stringify({ order: ['tip.nothing'] })],
    ['an unknown rung in rungs', JSON.stringify({ rungs: { 'consent.usage_analytics': { after: [] } } })],
    ['a bad prerequisite', JSON.stringify({ rungs: { 'tip.scan': { after: ['entries>five'] } } })],
    ['a bad usedWhen', JSON.stringify({ rungs: { 'tip.scan': { usedWhen: 'telepathy' } } })],
  ])('%s falls back to the catalog ladder with the reason', (_name, json) => {
    const result = resolveLadder(MOMENTS_CATALOG, json);
    expect(result.ladder).toEqual(ladder);
    expect(result.problem).toMatch(/MOMENTS_LADDER_OVERRIDE/);
  });
});

describe('momentsSettingsFrom', () => {
  const config = { MOMENTS_ENGINE: true, MOMENTS_INAPP_PER_WEEK: 2, MOMENTS_INAPP_PER_DAY: 1, MOMENTS_PUSH_PER_WEEK: 3, MOMENTS_PUSH_PER_DAY: 1, MOMENTS_ACCOUNTANT_SPENDS: true, MOMENTS_TIPS_MORE_PER_WEEK: 2, MOMENTS_TIPS_NORMAL_PER_WEEK: 1, MOMENTS_TIPS_FEWER_EVERY_DAYS: 14 };

  it('applies a good override and says nothing', () => {
    const warnings: string[] = [];
    const settings = momentsSettingsFrom({ ...config, MOMENTS_LADDER_OVERRIDE: JSON.stringify({ order: ['tip.portal'] }) }, (m) => warnings.push(m));
    expect(ladderOfSettings(settings).map((r) => r.id)[0]).toBe('tip.portal');
    expect(warnings).toEqual([]);
  });

  it('logs a warning for a bad override and keeps the catalog ladder', () => {
    const warnings: string[] = [];
    const settings = momentsSettingsFrom({ ...config, MOMENTS_LADDER_OVERRIDE: '{nope' }, (m) => warnings.push(m));
    expect(ladderOfSettings(settings)).toEqual(ladder);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('MOMENTS_LADDER_OVERRIDE is not valid JSON');
  });

  it('settings without a ladder (the test harness’s) use the catalog’s', () => {
    expect(ladderOfSettings({})).toEqual(ladder);
  });
});
