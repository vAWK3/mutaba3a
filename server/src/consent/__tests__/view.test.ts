import { describe, expect, it } from 'vitest';
import type { ConsentCountRecord } from '../../repositories/ports.js';
import { acceptedCurrent, checkedEntry, CONSENT_COUNT_MIN_SHOWN, consentStatesOf, operatorConsentRows } from '../view.js';
import { CONSENT_CATALOG } from '../catalog.js';

/** MUT-1112 AC3, AC6, AC7, AC9 (ADR-386): the person's consent states, the answer checks and the operator's table. */
const count = (consentId: string, version: number, surface: ConsentCountRecord['surface'], choice: 'yes' | 'no', n: number): ConsentCountRecord => ({ consentId, version, surface, choice, count: n });

describe('consentStatesOf', () => {
  it('lists every person-scope consent, asking when never answered', () => {
    expect(consentStatesOf([])).toEqual([
      { id: 'usage_analytics', version: 2, answer: null, ask: true },
      { id: 'receipt_ai', version: 2, answer: null, ask: true },
    ]);
  });

  it('asks a legacy v1 no once, and never a yes', () => {
    const at = new Date('2026-12-03T10:00:00Z');
    const base = { userId: 'u', consentId: 'usage_analytics', surface: 'ios' as const, answeredAt: at };
    expect(consentStatesOf([{ ...base, version: 1, choice: 'no', source: 'legacy' }])[0]).toEqual({ id: 'usage_analytics', version: 2, answer: { version: 1, choice: 'no', answeredAt: at.toISOString() }, ask: true });
    expect(consentStatesOf([{ ...base, version: 1, choice: 'yes', source: 'prompt' }])[0]!.ask).toBe(false);
    expect(consentStatesOf([{ ...base, version: 1, choice: 'no', source: 'settings' }])[0]!.ask).toBe(false);
  });

  it('MUT-778: asks again 90 days after a "Don\'t share" at the prompt, never after a Settings off', () => {
    const now = new Date('2026-12-12T09:00:00Z');
    const days = (n: number) => new Date(now.getTime() - n * 86_400_000);
    const no = (source: 'prompt' | 'settings', answeredAt: Date) => ({ userId: 'u', consentId: 'usage_analytics', surface: 'portal' as const, version: 2, choice: 'no' as const, source, answeredAt });
    expect(consentStatesOf([no('prompt', days(89))], undefined, now)[0]!.ask).toBe(false);
    expect(consentStatesOf([no('prompt', days(90))], undefined, now)[0]!.ask).toBe(true);
    expect(consentStatesOf([no('settings', days(400))], undefined, now)[0]!.ask).toBe(false);
  });
});

describe('checkedEntry', () => {
  const answer = { version: 2, choice: 'yes' as const, source: 'prompt' as const, surface: 'ios' as const };
  it('404s an unknown consent', () => {
    expect(() => checkedEntry('nope', answer)).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
  it('422s a version that is neither current nor in history, a surface it is not asked on, and a legacy device answer', () => {
    expect(() => checkedEntry('usage_analytics', { ...answer, version: 3 })).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
    expect(() => checkedEntry('notifications_desk', { ...answer, version: 1, surface: 'portal' })).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
    expect(() => checkedEntry('notifications_desk', { ...answer, version: 1, source: 'legacy' })).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
    expect(() => checkedEntry('notifications_reminders', { ...answer, version: 1, surface: 'portal' })).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED' }));
  });
  it('takes the current version and an older one in history', () => {
    expect(checkedEntry('usage_analytics', answer).id).toBe('usage_analytics');
    expect(checkedEntry('usage_analytics', { ...answer, version: 1, source: 'legacy' }).id).toBe('usage_analytics');
    expect(checkedEntry('notifications_reminders', { ...answer, version: 1, surface: 'android' }).id).toBe('notifications_reminders');
  });
});

describe('operatorConsentRows', () => {
  it('has a row per consent, answerable version (newest first) and surface, zeros included', () => {
    const rows = operatorConsentRows([]);
    expect(rows.map((r) => `${r.consentId} v${r.version} ${r.surface}`)).toEqual([
      'usage_analytics v2 ios',
      'usage_analytics v2 android',
      'usage_analytics v2 portal',
      'usage_analytics v1 ios',
      'usage_analytics v1 android',
      'usage_analytics v1 portal',
      'notifications_desk v1 ios',
      'notifications_desk v1 android',
      'notifications_reminders v1 ios',
      'notifications_reminders v1 android',
      'receipt_ai v2 ios',
      'receipt_ai v2 android',
      'receipt_ai v2 portal',
      'receipt_ai v1 ios',
      'receipt_ai v1 android',
      'receipt_ai v1 portal',
    ]);
    expect(rows.find((r) => r.version === 2)?.current).toBe(true);
    expect(rows.find((r) => r.version === 1 && r.consentId === 'usage_analytics')?.current).toBe(false);
  });

  it('gives yes, no and the yes rate per version when both counts are 5 or more', () => {
    const rows = operatorConsentRows([count('usage_analytics', 2, 'ios', 'yes', 12), count('usage_analytics', 2, 'ios', 'no', 8)]);
    expect(rows[0]).toEqual({ consentId: 'usage_analytics', version: 2, current: true, surface: 'ios', yes: 12, no: 8, yesRate: 0.6 });
  });

  it('hides a count under 5, and the yes rate whenever either count is hidden', () => {
    expect(CONSENT_COUNT_MIN_SHOWN).toBe(5);
    const rows = operatorConsentRows([count('usage_analytics', 1, 'portal', 'yes', 4), count('usage_analytics', 1, 'portal', 'no', 40), count('usage_analytics', 2, 'android', 'yes', 5), count('usage_analytics', 2, 'android', 'no', 5)]);
    const v1Portal = rows.find((r) => r.version === 1 && r.surface === 'portal')!;
    expect(v1Portal).toMatchObject({ yes: null, no: 40, yesRate: null });
    expect(rows.find((r) => r.version === 2 && r.surface === 'android')).toMatchObject({ yes: 5, no: 5, yesRate: 0.5 });
    expect(rows.find((r) => r.version === 2 && r.surface === 'portal')).toMatchObject({ yes: null, no: null, yesRate: null });
  });
});

describe('acceptedCurrent (MUT-1253)', () => {
  const at = new Date('2026-12-04T10:00:00Z');
  const yes = (version: number) => ({ userId: 'u', consentId: 'receipt_ai', version, choice: 'yes' as const, source: 'settings' as const, surface: 'portal' as const, answeredAt: at });
  const bumped = { ...CONSENT_CATALOG, consents: CONSENT_CATALOG.consents.map((c) => (c.id === 'receipt_ai' ? { ...c, version: 3, history: [2, 1] } : c)) };

  it('is a yes under the consent’s current version, nothing else', () => {
    expect(acceptedCurrent([], 'receipt_ai')).toBe(false);
    expect(acceptedCurrent([yes(2)], 'receipt_ai')).toBe(true);
    expect(acceptedCurrent([{ ...yes(2), choice: 'no' }], 'receipt_ai')).toBe(false);
    expect(acceptedCurrent([{ ...yes(2), consentId: 'usage_analytics' }], 'receipt_ai')).toBe(false);
    expect(acceptedCurrent([yes(2)], 'nope')).toBe(false);
  });

  it('a yes under an older version is not enough once the agreement changes', () => {
    // MUT-1319 (ADR-464): a yes to v1 (Google Cloud's AI in the EU) doesn't count for v2 (Anthropic, its regions).
    expect(acceptedCurrent([yes(1)], 'receipt_ai')).toBe(false);
    expect(acceptedCurrent([yes(2)], 'receipt_ai', bumped)).toBe(false);
    expect(acceptedCurrent([yes(3)], 'receipt_ai', bumped)).toBe(true);
  });
});
