import { describe, expect, it } from 'vitest';
import { answerableVersions, askedByEngine, catalogProblems, CONSENT_CATALOG, consentEntry, parseCatalog, personConsents } from '../catalog.js';

/**
 * MUT-1112 AC4, AC5 (ADR-386): the catalog the server boots with, and the rules it is checked against (unique ids, 3–4
 * items per list, string ids, every history version older than the current one, device asks never on the portal).
 */
const clone = () => structuredClone(CONSENT_CATALOG) as unknown as { version: string; consents: Array<Record<string, unknown> & { strings: Record<string, unknown> }> };

describe('the consent catalog', () => {
  it('holds usage_analytics v2 (history [1], person), notifications_desk v1 and notifications_reminders v1 (device)', () => {
    expect(catalogProblems(CONSENT_CATALOG)).toEqual([]);
    expect(consentEntry('usage_analytics')).toMatchObject({ version: 2, history: [1], scope: 'person', surfaces: ['ios', 'android', 'portal'], reask: { accepted: 'never', declinedOlderVersion: 'once', declinedPromptAfterDays: 90 } });
    expect(consentEntry('notifications_desk')).toMatchObject({ version: 1, history: [], scope: 'device', permission: 'notifications', surfaces: ['ios', 'android'] });
    // MUT-1237: the reminders ask (MUT-606) is the same device-scope model, its own strings, the same notifications art.
    expect(consentEntry('notifications_reminders')).toMatchObject({
      version: 1,
      history: [],
      scope: 'device',
      permission: 'notifications',
      surfaces: ['ios', 'android'],
      illustration: 'consent_notifications',
      strings: { title: 'reminders.title', accept: 'reminders.accept', decline: 'reminders.decline' },
      reask: { accepted: 'never', declinedOlderVersion: 'never' },
    });
    // MUT-1253: the AI reading agreement, person scope, plain points rather than the two lists, no art. MUT-1319
    // (ADR-464): v2 names Anthropic and its regions instead of Google Cloud in the EU; a yes under v1 no longer counts.
    expect(consentEntry('receipt_ai')).toEqual({
      id: 'receipt_ai',
      version: 2,
      history: [1],
      scope: 'person',
      surfaces: ['ios', 'android', 'portal'],
      strings: { title: 'receiptAi.title', points: ['receiptAi.point1', 'receiptAi.point2', 'receiptAi.point3'], accept: 'receiptAi.accept', decline: 'receiptAi.decline' },
      reask: { accepted: 'never', declinedOlderVersion: 'never' },
    });
    expect(personConsents().map((c) => c.id)).toEqual(['usage_analytics', 'receipt_ai', 'marketing_email']);
    expect(answerableVersions(consentEntry('usage_analytics')!)).toEqual([2, 1]);
    expect(consentEntry('nope')).toBeNull();
  });

  it('MUT-2318 (ADR-724): marketing_email is a person consent the engine never asks (no strings, no art)', () => {
    expect(consentEntry('marketing_email')).toEqual({ id: 'marketing_email', version: 1, history: [], scope: 'person', surfaces: ['ios', 'android', 'portal'], reask: { accepted: 'never', declinedOlderVersion: 'never' } });
    expect(askedByEngine(consentEntry('marketing_email')!)).toBe(false);
    expect(personConsents().filter(askedByEngine).map((c) => c.id)).toEqual(['usage_analytics', 'receipt_ai']);
    const art = clone();
    art.consents.at(-1)!.illustration = 'consent_usage';
    expect(catalogProblems(art)).toContain('marketing_email: an entry without strings is never shown, so it has no illustration or motif');
  });

  it('refuses duplicate ids', () => {
    const bad = clone();
    bad.consents[1]!.id = 'usage_analytics';
    expect(catalogProblems(bad)).toContain('usage_analytics: duplicate id');
  });

  it('refuses a list of fewer than 3 or more than 4 items', () => {
    const short = clone();
    short.consents[0]!.strings.taken = ['usage.a', 'usage.b'];
    expect(catalogProblems(short)).toContain('usage_analytics: strings.taken must hold 3 to 4 items');
    const long = clone();
    long.consents[0]!.strings.notTaken = ['usage.a', 'usage.b', 'usage.c', 'usage.d', 'usage.e'];
    expect(catalogProblems(long)).toContain('usage_analytics: strings.notTaken must hold 3 to 4 items');
  });

  it('MUT-1253: takes plain points instead of the two lists, or beside them, and refuses half a pair or nothing to read', () => {
    const points = clone();
    points.consents[0]!.strings = { title: 'usage.title', points: ['usage.p1', 'usage.p2', 'usage.p3'], accept: 'usage.accept', decline: 'usage.decline' };
    expect(catalogProblems(points)).toEqual([]);
    const both = clone();
    both.consents[0]!.strings.points = ['usage.p1', 'usage.p2', 'usage.p3'];
    expect(catalogProblems(both)).toEqual([]);
    const half = clone();
    delete half.consents[0]!.strings.notTaken;
    expect(catalogProblems(half)).toContain('usage_analytics: strings.taken and strings.notTaken go together');
    const nothing = clone();
    nothing.consents[0]!.strings = { title: 'usage.title', accept: 'usage.accept', decline: 'usage.decline' };
    expect(catalogProblems(nothing)).toContain('usage_analytics: strings needs points or the taken and notTaken lists');
    const many = clone();
    many.consents[0]!.strings.points = ['usage.p1', 'usage.p2', 'usage.p3', 'usage.p4', 'usage.p5'];
    expect(catalogProblems(many)).toContain('usage_analytics: strings.points must hold 1 to 4 items');
    const extra = clone();
    extra.consents[0]!.strings.body = 'usage.body';
    expect(catalogProblems(extra)).toContain('usage_analytics: unknown string key body');
  });

  it('MUT-1253: the art and the motif are optional asset keys', () => {
    const bare = clone();
    delete bare.consents[0]!.illustration;
    delete bare.consents[0]!.motif;
    expect(catalogProblems(bare)).toEqual([]);
    const bad = clone();
    bad.consents[0]!.illustration = 'Not A Key';
    expect(catalogProblems(bad)).toContain('usage_analytics: illustration must be an asset key');
  });

  it('refuses a string that is text rather than a string id, and a repeated string id', () => {
    const text = clone();
    text.consents[0]!.strings.title = 'Share usage counts?';
    expect(catalogProblems(text)).toContain('usage_analytics: strings.title must be a string id like usage.title');
    const repeated = clone();
    repeated.consents[1]!.strings.accept = 'usage.accept';
    expect(catalogProblems(repeated)).toContain('notifications_desk: strings.accept repeats usage.accept');
  });

  it('refuses a history version that is not older than the current one', () => {
    const bad = clone();
    bad.consents[0]!.history = [2];
    expect(catalogProblems(bad)).toContain('usage_analytics: every history version must be older than version');
  });

  it('refuses a device-scope ask on the portal, an OS permission on a person-scope ask, and an unknown key', () => {
    const portal = clone();
    portal.consents[1]!.surfaces = ['ios', 'portal'];
    expect(catalogProblems(portal)).toContain('notifications_desk: a device-scope ask has no portal surface');
    const permission = clone();
    permission.consents[0]!.permission = 'notifications';
    expect(catalogProblems(permission)).toContain('usage_analytics: an OS permission is per device (scope device)');
    const extra = clone();
    extra.consents[0]!.body = 'paragraphs';
    expect(catalogProblems(extra)).toContain('usage_analytics: unknown key body');
  });

  it('refuses a re-ask rule other than accepted never', () => {
    const bad = clone();
    bad.consents[0]!.reask = { accepted: 'once', declinedOlderVersion: 'once' };
    expect(catalogProblems(bad)).toContain('usage_analytics: reask must be { accepted: never, declinedOlderVersion: once | never, declinedPromptAfterDays?: whole days ≥ 1 }');
  });

  it('MUT-778: declinedPromptAfterDays is optional, and a whole number of days from 1 when present', () => {
    for (const days of [0, -5, 1.5, '90']) {
      const bad = clone();
      (bad.consents[0]!.reask as Record<string, unknown>).declinedPromptAfterDays = days;
      expect(catalogProblems(bad)).toContain('usage_analytics: reask must be { accepted: never, declinedOlderVersion: once | never, declinedPromptAfterDays?: whole days ≥ 1 }');
    }
    const without = clone();
    without.consents[0]!.reask = { accepted: 'never', declinedOlderVersion: 'once' };
    expect(catalogProblems(without)).toEqual([]);
  });

  it('parseCatalog throws with every problem listed', () => {
    const bad = clone();
    bad.version = 'one';
    bad.consents[0]!.version = 0;
    expect(() => parseCatalog(bad)).toThrow(/version must be a semver string[\s\S]*version must be a positive integer/);
  });
});
