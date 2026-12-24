import { describe, expect, it } from 'vitest';
import { ORG_A, ORG_B, me, profile } from '../../../__tests__/harness';
import type { BillingEntitlement } from '../../../api/client';
import type { NavModel } from '../../nav/useNavSections';
import { isSearchKey, pagesMatching, parseFound, scopesOf, searchReady, targetOf } from '../searchRules';

const LOCKED: BillingEntitlement = { state: 'LOCKED', source: 'TRIAL', tier: 'FREELANCER', until: null };
const studio = profile({ id: ORG_A, name: 'Rimal Studio', type: 'BUSINESS' });
const law = profile({ id: ORG_B, name: 'Nasser Law', type: 'BUSINESS' });
const ID = '11111111-1111-4111-8111-111111111111';

describe('what asks the server', () => {
  it.each([['g', false], ['go', true], ['ا', false], ['شركة', true], ['5', false], ['٥٥', true], ['1,2', true], [' ', false], ['+', false]])('%s: %s', (typed, ready) => expect(searchReady(typed)).toBe(ready));
});

describe('where it looks', () => {
  it('the open business first, every business when there is another', () => {
    expect(scopesOf(me([studio]), studio, false, false)).toEqual([{ kind: 'business', profileId: ORG_A, name: 'Rimal Studio' }]);
    expect(scopesOf(me([studio, law]), studio, false, false).map((s) => s.kind)).toEqual(['business', 'all']);
  });
  it('an accountant’s desk: their clients alone, and the same from Settings when they have no business', () => {
    expect(scopesOf(me([studio, law]), null, true, true)).toEqual([{ kind: 'clients' }]);
    expect(scopesOf(me([]), null, false, true)).toEqual([{ kind: 'clients' }]);
  });
  it('a locked business is not asked', () => {
    const locked = { ...studio, billing: LOCKED };
    expect(scopesOf({ ...me([locked]), billingStanding: 'locked' } as never, locked, false, false)).toEqual([]);
    expect(scopesOf({ ...me([locked, law]), billingStanding: 'locked' } as never, locked, false, false)).toEqual([{ kind: 'all' }]);
  });
});

describe('where a result opens', () => {
  const at = (kind: Parameters<typeof targetOf>[0], over: object = {}) => targetOf(kind, { id: ID, profileId: ORG_A, draft: false, direction: null, ...over });
  it('a person or a project on its page, a record over the page', () => {
    expect(at('customers')).toEqual({ at: 'page', to: `/p/${ORG_A}/clients/${ID}` });
    expect(at('suppliers')).toEqual({ at: 'page', to: `/p/${ORG_A}/vendors/${ID}` });
    expect(at('projects')).toEqual({ at: 'page', to: `/p/${ORG_A}/projects/${ID}` });
    expect([at('quotes'), at('quotes', { draft: true }), at('documents'), at('expenses'), at('bills'), at('cheques', { direction: 'RECEIVED' }), at('cheques', { direction: 'ISSUED' })].map((t) => t.at === 'over' && t.found.split(':')[0])).toEqual(['document', 'draft', 'document', 'expense', 'bill', 'cheque_in', 'cheque_out']);
  });
  it('an address with something else in it opens nothing', () => {
    expect(parseFound(`expense:${ID}`)).toEqual({ kind: 'expense', id: ID });
    for (const bad of [undefined, 'expense', `note:${ID}`, 4]) expect(parseFound(bad)).toBeNull();
  });
});

it('pages are found by their name in the language read, any spelling', () => {
  const model = { sections: [{ group: 'money', items: [{ id: 'income', to: '/p/a/owed', label: 'الدخل', icon: 'income', count: 0 }, { id: 'budget', to: '/p/a/budget', label: 'الموازنة', icon: 'budget', count: 0 }] }], lit: null, bar: [], desk: false } as unknown as NavModel;
  const find = (typed: string) => pagesMatching(typed, model, { to: '/settings', label: 'الإعدادات' }, (key) => key).map((page) => page.id);
  expect(find('موازنه')).toEqual(['budget']);
  expect(find('الاعدادات')).toEqual(['settings']);
  expect(find('ا')).toEqual([]);
});

it('/ is the key on a Latin, a Hebrew and an Arabic keyboard, never with a modifier', () => {
  const key = (over: object) => isSearchKey({ key: '/', code: 'Slash', ctrlKey: false, metaKey: false, altKey: false, ...over });
  expect([key({}), key({ key: '.' }), key({ key: 'ظ' }), key({ code: 'Digit7' })]).toEqual([true, true, true, true]);
  expect([key({ metaKey: true }), key({ key: '.', code: 'Period' }), key({ key: '?' })]).toEqual([false, false, false]);
});
