import { describe, expect, it } from 'vitest';
import { CONTEXT_STRING_MAX, contextPackOf, storedContextPack } from '../context-pack.js';
import { incidentLinkOf, priorityOf, SUPPORT_CATEGORIES } from '../priority.js';

/** MUT-1240 (plan D5, D6): the context pack's allow-list, and category → priority. */
const SERVER = { plan: 'solo', locale: 'ar' };

describe('contextPackOf (MUT-1240 D5)', () => {
  it('keeps the allowed keys and drops everything else', () => {
    const pack = contextPackOf({ platform: 'ios', appVersion: '0.7.1', route: '/p/x/expenses', screen: 'expenses', lastErrorId: 'e1', lastRequestIds: ['r1'], guideId: 'scan', amount: 1200, customerName: 'Acme', note: 'secret' }, SERVER);
    expect(pack).toEqual({ platform: 'ios', appVersion: '0.7.1', route: '/p/x/expenses', screen: 'expenses', lastErrorId: 'e1', lastRequestIds: ['r1'], guideId: 'scan', plan: 'solo', locale: 'ar' });
  });

  it('keeps the feature Help was opened from, cut to 200 characters (MUT-1243)', () => {
    expect(contextPackOf({ feature: 'expenses' }, SERVER)).toMatchObject({ feature: 'expenses' });
    expect((contextPackOf({ feature: 'x'.repeat(500) }, SERVER) as { feature: string }).feature).toHaveLength(200);
  });

  it('keeps the refusal code and the refused request id (MUT-1952); a code of another shape is dropped', () => {
    expect(contextPackOf({ errorCode: 'ALLOCATION_HELD', requestId: 'req-9' }, SERVER)).toEqual({ errorCode: 'ALLOCATION_HELD', requestId: 'req-9', plan: 'solo', locale: 'ar' });
    expect(contextPackOf({ errorCode: 'held for Acme Ltd', requestId: 'r'.repeat(500) }, SERVER)).toEqual({ requestId: 'r'.repeat(CONTEXT_STRING_MAX), plan: 'solo', locale: 'ar' });
    expect(storedContextPack({ errorCode: 'INTERNAL', plan: 'solo', locale: 'ar' })).toMatchObject({ errorCode: 'INTERNAL' });
  });

  it('plan and locale come from the server, never the client', () => {
    expect(contextPackOf({ plan: 'firm', locale: 'en' }, SERVER)).toEqual({ plan: 'solo', locale: 'ar' });
    expect(contextPackOf({ plan: 'firm' }, { plan: null, locale: null })).toEqual({});
  });

  it('caps strings at 200 characters and request ids at five', () => {
    const pack = contextPackOf({ route: 'x'.repeat(500), lastRequestIds: ['1', '2', '3', '4', '5', '6', 7, 'y'.repeat(300)] }, SERVER)!;
    expect(pack.route).toHaveLength(CONTEXT_STRING_MAX);
    expect(pack.lastRequestIds).toEqual(['1', '2', '3', '4', '5']);
  });

  it('drops a value of the wrong type without refusing the rest', () => {
    expect(contextPackOf({ platform: 'windows', screen: 42, route: '/home' }, SERVER)).toEqual({ route: '/home', plan: 'solo', locale: 'ar' });
  });

  it('null (the person removed the line) stays null; nothing sent gives only the server lines', () => {
    expect(contextPackOf(null, SERVER)).toBeNull();
    expect(contextPackOf(undefined, SERVER)).toEqual({ plan: 'solo', locale: 'ar' });
    expect(contextPackOf('route=/x', SERVER)).toEqual({ plan: 'solo', locale: 'ar' });
    expect(contextPackOf(['x'], SERVER)).toEqual({ plan: 'solo', locale: 'ar' });
  });

  it('a stored pack is read back through the same allow-list', () => {
    expect(storedContextPack({ plan: 'solo', route: '/a', email: 'x@y.z' })).toEqual({ plan: 'solo', route: '/a' });
    expect(storedContextPack(null)).toBeNull();
  });
});

describe('priorityOf (MUT-1240 D6)', () => {
  it('P1 for sign-in, money, Tax Authority and security; P3 for ideas; P2 otherwise', () => {
    expect(Object.fromEntries(SUPPORT_CATEGORIES.map((c) => [c, priorityOf(c)]))).toEqual({ signin: 'P1', money: 'P1', tax_authority: 'P1', security: 'P1', how_to: 'P2', billing: 'P2', idea: 'P3', other: 'P2' });
  });

  it('only a security thread carries the incident procedure link', () => {
    expect(incidentLinkOf('security')).toBe('docs/operations/incident-procedure.md');
    expect(incidentLinkOf('money')).toBeNull();
  });
});
