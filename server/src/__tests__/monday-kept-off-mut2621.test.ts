import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KEPT_OFF_FEATURE_NAMES } from '../email/templates/support-copy.js';
import { FEATURE_REGISTRY, FEATURES, featureStates, offKey, type FeatureEntry } from '../features.js';
import { offForEveryoneDue } from '../operator/kept-off.js';
import { harness, NEWS_JOB_TOKEN, operator, person, type Harness } from './helpers/operator-harness.js';
import { readable } from '../test/mail-text.js';
import { seen } from '../test/mail-html.js';

/**
 * MUT-2621 (Basel, 2026-12-26: "reminder in Monday's mail"): a feature kept off for everyone for seven days is a section of
 * Monday's support-numbers mail, every Monday until it is turned on or decided.
 */
const DAY = 86_400_000;
const since = new Date('2026-12-25T00:00:00Z');
const at = (days: number) => new Date(since.getTime() + days * DAY);
const held: FeatureEntry = { kind: 'launch', keptOff: { by: 'Basel', since: '2026-12-25', why: 'MUT-1: trying it alone' } };
const features = (due: Array<{ feature: string }>) => due.map((d) => d.feature);

describe('what Monday’s mail reminds of', () => {
  const registry = { budget: held };

  it('is due on the seventh day, not the sixth, and again the Monday after', () => {
    expect(offForEveryoneDue({}, at(6), registry)).toEqual([]);
    expect(features(offForEveryoneDue({}, at(7), registry))).toEqual(['budget']);
    expect(features(offForEveryoneDue({}, at(14), registry))).toEqual(['budget']);
  });

  it('stops when the feature is turned on, by its server switch or in the registry, and once decided', () => {
    expect(offForEveryoneDue({ budget: true }, at(14), registry)).toEqual([]);
    expect(offForEveryoneDue({}, at(14), { budget: { kind: 'launch' } })).toEqual([]);
    expect(offForEveryoneDue({}, at(14), { budget: { kind: 'launch', keptOff: { by: 'Basel', since: '2026-12-25', why: 'x', decided: '2026-12-30' } } })).toEqual([]);
    expect(features(offForEveryoneDue({ budget: false }, at(14), registry))).toEqual(['budget']);
  });
});

describe('Monday’s mail', () => {
  const run = (h: Harness, monday: string) => {
    h.clock.now = new Date(monday);
    return h.app.request('/jobs/v1/support/weekly', { method: 'POST', headers: { 'x-job-token': NEWS_JOB_TOKEN } });
  };
  async function reader(locale: 'ar' | 'en') {
    const h = harness({ supportDesk: true });
    const op = await operator(h);
    await h.store.users.setLocale(op.id, locale, h.clock.now);
    const mails = () => h.outbox.list({ to: op.email }).filter((m) => m.template === 'support-weekly');
    return { h, mails };
  }

  it('has no section until seven days have passed, then has it every Monday', async () => {
    const { h, mails } = await reader('en');
    // 2026-12-28 is three days after the three holds of 2026-12-25; 2027-01-04 is ten.
    expect((await run(h, '2026-12-28T06:00:00Z')).status).toBe(200);
    expect(readable(mails()[0]!.text)).not.toContain('Off for everyone');
    expect(mails()[0]!.html).not.toContain('data-section');
    await run(h, '2027-01-04T06:00:00Z');
    await run(h, '2027-01-11T06:00:00Z');
    for (const [i, days] of [[1, 10], [2, 17]] as const) {
      const { text } = mails()[i]!;
      for (const name of ['Accountant access', 'Team', 'Foreign currency documents']) expect(readable(text)).toContain(`Off for everyone: ${name}`);
      expect(readable(text)).toContain('Turned off by: Basel');
      expect(readable(text)).toContain('Why: MUT-577: PIN share links only, opens per person, by an operator grant');
      expect(readable(text)).toContain(`Days: ${days}`);
      // Under the numbers, not above them.
      expect(text.indexOf('Opened:')).toBeLessThan(text.indexOf('Off for everyone'));
    }
  });

  it('writes the section in the operator’s language', async () => {
    const { h, mails } = await reader('ar');
    await run(h, '2027-01-04T06:00:00Z');
    expect(readable(mails()[0]!.text)).toContain('ميزة مغلقة للجميع: وصول المحاسب');
    expect(readable(mails()[0]!.text)).toContain('عدد الأيام: 10');
    expect(seen(mails()[0]!.html)).toContain('عدد الأيام 10');
  });

  it('says nothing of a feature turned off for one person', async () => {
    const { h, mails } = await reader('en');
    const p = await person(h);
    await h.store.features.turnOff({ userId: p.id, feature: offKey('budget'), by: 'operator', reason: 'Too early', at: since, audit: [] });
    await run(h, '2027-01-04T06:00:00Z');
    expect(readable(mails()[0]!.text)).not.toContain('Budget');
    expect(readable(mails()[0]!.text)).not.toContain('Too early');
  });
});

describe('the names the mail uses', () => {
  it.each(['ar', 'en', 'he'] as const)('are the operator console’s, for every feature that can be kept off (%s)', (locale) => {
    const console = JSON.parse(readFileSync(new URL(`../../../src/hosted/i18n/${locale}.json`, import.meta.url), 'utf8')).hosted.operator.features;
    const launch = FEATURES.filter((f) => FEATURE_REGISTRY[f].kind === 'launch');
    expect(Object.keys(KEPT_OFF_FEATURE_NAMES[locale]).sort()).toEqual([...launch].sort());
    for (const f of launch) expect([f, KEPT_OFF_FEATURE_NAMES[locale][f]]).toEqual([f, console[f].label]);
  });
});

describe('off for everyone on the operator’s list', () => {
  it('a feature the server has off altogether says so, grant or not', () => {
    const states = featureStates({ everyone: {}, unavailable: new Set(['accountant_access']) }, ['accountant_access'], []);
    expect(states.find((s) => s.feature === 'accountant_access')).toMatchObject({ on: false, why: 'unavailable', everyone: false });
  });
});
