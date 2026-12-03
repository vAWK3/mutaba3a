import { describe, expect, it } from 'vitest';
import type { MessageRecipient } from '../../../../api/client';
import { contentOf, filterOf, goingIds, initialSend, sendBody, sendReducer } from '../sendRules';

const r = (profileId: string, over: Partial<MessageRecipient> = {}): MessageRecipient => ({ profileId, name: profileId, locale: 'ar', missing: [], channels: ['app'], excluded: null, ...over });
const starters = [{ key: 'holiday', name: { ar: 'a', en: 'b', he: 'c' }, bodies: { ar: 'x', en: 'y', he: 'z' } }];

describe('the send state', () => {
  it('starts at Message, or at Who when a template came with it', () => {
    expect(initialSend().step).toBe(1);
    expect(initialSend({ kind: 'template', id: 'abc' }).step).toBe(2);
  });
  it('turns the Who choice into the API filter, and none until a client is picked', () => {
    let state = initialSend();
    expect(filterOf(state)).toEqual({ kind: 'all' });
    state = sendReducer(state, { type: 'who', who: 'pick' });
    expect(filterOf(state)).toBeNull();
    state = sendReducer(state, { type: 'pick', id: 'p1' });
    expect(filterOf(state)).toEqual({ kind: 'pick', profileIds: ['p1'] });
    state = sendReducer(sendReducer(state, { type: 'who', who: 'period' }), { type: 'periodKind', kind: 'YEARLY' });
    expect(filterOf(state)).toEqual({ kind: 'vatPeriod', periodKind: 'YEARLY' });
  });
  it('sends a template by id, a ready-made one and a one-off by their bodies, and nothing while empty', () => {
    expect(contentOf(initialSend({ kind: 'template', id: 't1' }), starters, [{ id: 't1' } as never])).toEqual({ templateId: 't1' });
    expect(contentOf(initialSend({ kind: 'starter', key: 'holiday' }), starters, [])).toEqual({ bodies: starters[0].bodies });
    const write = initialSend({ kind: 'write' });
    expect(contentOf(write, starters, [])).toBeNull();
    expect(contentOf(sendReducer(write, { type: 'text', locale: 'ar', text: ' مرحبا ' }), starters, [])).toEqual({ bodies: { ar: 'مرحبا' } });
  });
  it('forgets Send anyway when the audience or the text changes', () => {
    const state = sendReducer(initialSend(), { type: 'anyway', id: 'p1' });
    expect(state.sendAnyway).toEqual(['p1']);
    expect(sendReducer(state, { type: 'who', who: 'noReceipts' }).sendAnyway).toEqual([]);
  });
});

describe('who goes, and the body', () => {
  const list = [r('a'), r('b', { missing: ['vatDueDate'] }), r('c', { excluded: 'CADENCE_DAY' }), r('d', { missing: ['vatPeriod'] })];
  it('leaves out missing details by default and the cadence always; Send anyway puts one back', () => {
    expect(goingIds(list, [])).toEqual(['a']);
    expect(goingIds(list, ['b', 'c'])).toEqual(['a', 'b']);
  });
  it('confirms every listed id the cadence leaves in, and Send anyway only names those missing a detail', () => {
    const body = sendBody({ templateId: 't' }, { kind: 'all' }, list, ['b', 'a', 'c'], undefined);
    expect(body.confirmedIds).toEqual(['a', 'b', 'd']);
    expect(body.sendAnyway).toEqual(['b']);
    expect(body.whatsapp).toBe(false);
    expect('scheduledFor' in body).toBe(false);
    expect(sendBody({ templateId: 't' }, { kind: 'all' }, list, [], '2026-12-04T07:00:00.000Z').scheduledFor).toBe('2026-12-04T07:00:00.000Z');
  });
});
