import { describe, expect, it } from 'vitest';
import { ORG_A, ORG_B, profile } from '../../__tests__/harness';
import ar from '../../i18n/ar.json';
import en from '../../i18n/en.json';
import he from '../../i18n/he.json';
import { GROUPS, PAGE_BUILT, PLACES, deskPlaceOf, deskPlacesFor, navKindOf, placeOf, placesFor, type PlaceFacts, type PlaceId } from '../places';

/** MUT-2540: who sees which place, in which order, and what a page lights. */
const ALL = ['review_inbox', 'budget', 'projects_v2', 'expense_events', 'general_ledger', 'cheques', 'quotes'];
const facts = (overrides: Partial<Parameters<typeof profile>[0]> = {}, more: Partial<PlaceFacts> = {}): PlaceFacts => ({ profile: profile(overrides), features: ALL, ...more });
const shape = (f: PlaceFacts) => placesFor(f).map((s) => [s.group, s.places.map((p) => p.id)]);
const ids = (f: PlaceFacts) => placesFor(f).flatMap((s) => s.places.map((p) => p.id));
const BUILT = {} as PlaceFacts['built'];

describe('placesFor', () => {
  it('gives an owner the approved sidebar once every page is built', () => {
    expect(shape(facts({ role: 'OWNER' }, { built: BUILT }))).toEqual([
      ['top', ['home', 'waiting', 'unassigned']],
      ['money', ['income', 'quotes', 'cheques', 'expenses', 'statements', 'exchange']],
      ['people', ['customers', 'suppliers']],
      ['plan', ['reports', 'budget', 'projects', 'events']],
      ['business', ['business']],
    ]);
  });

  it('leaves out a page that is not built, and keeps today’s Statements in its place', () => {
    const none = Object.fromEntries(Object.keys(PAGE_BUILT).map((id) => [id, false]));
    const sections = placesFor(facts({}, { built: none }));
    const all = sections.flatMap((s) => s.places);
    expect(all.map((p) => p.id)).toEqual(['home', 'income', 'expenses', 'statements', 'exchange', 'customers', 'reports', 'budget', 'projects', 'events', 'business']);
    expect(all.find((p) => p.id === 'statements')?.path).toBe('/expenses/statements');
  });

  it('turns one place on with its one line', () => {
    const none = Object.fromEntries(Object.keys(PAGE_BUILT).map((id) => [id, false]));
    expect(ids(facts({}, { built: none }))).not.toContain('suppliers');
    expect(ids(facts({}, { built: { ...none, suppliers: true } }))).toContain('suppliers');
  });

  it('gives a bookkeeper the same places with the Ledger where the server names it, and never the owner', () => {
    expect(ids(facts({ role: 'BOOKKEEPER' }))).toContain('ledger');
    expect(ids(facts({ role: 'OWNER' }))).not.toContain('ledger');
    expect(ids(facts({ role: 'BOOKKEEPER' }, { features: [] }))).not.toContain('ledger');
  });

  it('gives a submitter Expenses and Waiting for you (what came back to them)', () => {
    expect(ids(facts({ role: 'SUBMITTER' }, { built: { ...PAGE_BUILT, waiting: false } }))).toEqual(['expenses']);
    expect(ids(facts({ role: 'SUBMITTER' }, { built: BUILT }))).toEqual(['expenses', 'waiting']);
  });

  it('gives You its own sidebar: Customers and Projects only with records, Budget until Your year is built (MUT-2455)', () => {
    const you = { type: 'PERSONAL', isPersonalDefault: true } as const;
    const goals = { features: [...ALL, 'savings_goals'] };
    expect(shape(facts(you))).toEqual([
      ['top', ['home', 'waiting']],
      ['plan', ['budget', 'events', 'reports']],
      ['money', ['expenses', 'income', 'statements', 'exchange']],
    ]);
    expect(shape(facts(you, { records: { customers: true, projects: true } }))).toEqual([
      ['top', ['home', 'waiting']],
      ['plan', ['budget', 'events', 'projects', 'reports']],
      ['money', ['expenses', 'income', 'statements', 'exchange']],
      ['people', ['customers']],
    ]);
    expect(shape(facts(you, { ...goals, built: BUILT }))[1]).toEqual(['plan', ['goals', 'year', 'events', 'reports']]);
    expect(shape(facts(you, goals))[1]).toEqual(['plan', ['goals', 'budget', 'events', 'reports']]);
    expect(ids(facts(you, { built: BUILT }))).not.toContain('goals');
  });

  it('keeps today’s pages for another profile typed Personal, without Business or suppliers', () => {
    const personal = ids(facts({ type: 'PERSONAL' }, { features: [...ALL, 'savings_goals'], built: { ...PAGE_BUILT, goals: true, year: true } }));
    expect(personal).not.toContain('goals');
    expect(personal).not.toContain('year');
    expect(personal).toEqual(expect.arrayContaining(['home', 'expenses', 'income', 'exchange', 'customers', 'reports', 'budget', 'projects', 'events']));
    for (const id of ['business', 'suppliers', 'quotes', 'cheques', 'unassigned']) expect(personal).not.toContain(id);
  });

  it('leaves out what the server has off', () => {
    const shown = ids(facts({}, { features: [], statements: false }));
    for (const id of ['budget', 'projects', 'statements', 'ledger', 'cheques', 'quotes']) expect(shown).not.toContain(id);
    // Events stands where Groups did
    expect(shown).toContain('events');
    expect(ids(facts({}, { features: [], built: { ...PAGE_BUILT, waiting: false } }))).not.toContain('waiting');
    // MUT-2547: its files come through To review's inbox
    expect(ids(facts({}, { features: [] }))).not.toContain('unassigned');
    expect(ids(facts({}, { features: ['review_inbox'] }))).toContain('unassigned');
  });

  it('leaves a locked profile only its Business page', () => {
    expect(ids(facts({}, { locked: true }))).toEqual(['business']);
    expect(ids(facts({ type: 'PERSONAL' }, { locked: true }))).toEqual([]);
    // You has no Business page and is never left without places
    expect(ids(facts({ isPersonalDefault: true }, { locked: true }))).toContain('expenses');
  });
});

describe('navKindOf', () => {
  it('reads the role before the type', () => {
    expect(navKindOf(profile({ role: 'SUBMITTER' }))).toBe('submitter');
    expect(navKindOf(profile({ type: 'PERSONAL' }))).toBe('personal');
    expect(navKindOf(profile({ type: 'PERSONAL', isPersonalDefault: true }))).toBe('you');
    expect(navKindOf(profile())).toBe('business');
  });
});

describe('placeOf', () => {
  it.each<[string, PlaceId | null]>([
    ['', 'home'],
    ['/owed', 'income'],
    ['/owed/invoices', 'income'],
    ['/documents/issued/x', 'income'],
    ['/review', 'waiting'],
    ['/waiting', 'waiting'],
    ['/expenses', 'expenses'],
    ['/expenses/receipts/x', 'expenses'],
    ['/expenses/statements', 'statements'],
    ['/expenses/statements/x', 'statements'],
    ['/expenses/groups/x', 'events'],
    ['/check', 'expenses'],
    ['/clients/x', 'customers'],
    ['/projects/x', 'projects'],
    ['/firm/vat', 'business'],
    ['/price-list', 'business'],
    ['/business', 'business'],
    [`/profiles/${ORG_A}/brand`, 'business'],
    [`/profiles/${ORG_B}`, null],
    ['/settings/plan', null],
  ])('/p/:id%s lights %s', (path, id) => {
    expect(placeOf(`/p/${ORG_A}${path}`)).toBe(id);
  });

  it('lights Expenses on a supplier’s page until the list of suppliers exists', () => {
    expect(placeOf(`/p/${ORG_A}/vendors/x`, { suppliers: false })).toBe('expenses');
    expect(placeOf(`/p/${ORG_A}/vendors/x`, { suppliers: true })).toBe('suppliers');
  });

  it('lights Reports on the account-level page and nothing elsewhere outside a profile', () => {
    expect(placeOf('/reports')).toBe('reports');
    expect(placeOf('/settings')).toBeNull();
    expect(placeOf('/client-books')).toBeNull();
  });
});

describe('the desk', () => {
  const desk = (f: Partial<Parameters<typeof deskPlacesFor>[0]> = {}) => deskPlacesFor({ waiting: true, messages: false, fees: false, reviewer: false, teamOf: null, ...f });
  it('starts with Waiting for you and Clients, and adds what is on for the person', () => {
    expect(desk().map((s) => [s.group, s.places.map((p) => p.id)])).toEqual([['top', ['waiting', 'clients']]]);
    expect(desk({ messages: true, fees: true, reviewer: true, teamOf: ORG_A }).map((s) => [s.group, s.places.map((p) => p.id)])).toEqual([
      ['top', ['waiting', 'clients', 'messages']],
      ['office', ['fees', 'reviews', 'team']],
    ]);
  });
  it('leaves Waiting for you out where the server has accountant access off', () => {
    expect(desk({ waiting: false })[0].places.map((p) => p.id)).toEqual(['clients']);
  });
  it('lights the open page', () => {
    expect(deskPlaceOf('/client-books/waiting', undefined)).toBe('waiting');
    expect(deskPlaceOf('/client-books', undefined)).toBe('clients');
    expect(deskPlaceOf('/client-books', 'messages')).toBe('messages');
    expect(deskPlaceOf('/client-books', 'invites')).toBe('clients');
    expect(deskPlaceOf('/client-books/reviews', undefined)).toBe('reviews');
    expect(deskPlaceOf(`/client-books/${ORG_A}/check`, undefined)).toBe('clients');
    expect(deskPlaceOf('/reports', undefined)).toBeNull();
  });
});

describe('the registry', () => {
  it('lists every place in a group, and names each in three languages', () => {
    const grouped = new Set(Object.values(GROUPS).flatMap((groups) => groups.flatMap((g) => g.places)));
    expect([...grouped].sort()).toEqual(Object.keys(PLACES).sort());
    const read = (dictionary: unknown, key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], dictionary);
    for (const { label } of Object.values(PLACES)) for (const dictionary of [ar, en, he]) expect(read(dictionary, label), label).toEqual(expect.any(String));
  });
});

describe('MUT-2612: Matters', () => {
  const matters = { state: 'CONNECTED', disconnectedOn: null, canCreate: true } as const;
  it('shows before Projects only where the profile has Malafat matters, never to a submitter', () => {
    expect(ids(facts({ role: 'OWNER' }))).not.toContain('matters');
    const shown = ids(facts({ role: 'OWNER', matters }));
    expect(shown.indexOf('matters')).toBeLessThan(shown.indexOf('projects'));
    expect(ids(facts({ role: 'SUBMITTER', matters }))).not.toContain('matters');
  });
  it('lights its own place', () => {
    expect(placeOf('/p/x/matters')).toBe('matters');
  });
});
