import { describe, expect, it } from 'vitest';
import { createMemoryHistory } from '@tanstack/react-router';
import { ORG_A, ORG_B, me, profile } from '../../__tests__/harness';
import type { HostedProfile } from '../../api/client';
import { destinationsFor } from '../../data/roleAccess';
import { destinationPath } from '../destinations';
import { businessCards } from '../../pages/business/businessCards';
import { profilePageRows } from '../../pages/profile/profileSections';
import { createPortalQueryClient } from '../../queryClient';
import { createPortalRouter } from '../../router';
import { PROFILE_SECTIONS } from '../youRoutes';
import { NO_PLACE, navKindOf, placeOf, placePath, placesFor } from '../places';
import { moved, type CameFrom } from '../nav/cameFrom';
import { navSwitchTarget } from '../nav/navSwitch';
import { specialItems, specialPath } from '../specialItems';

/** MUT-2540: nothing the portal reached before the sidebar may be lost to it. */
const FEATURES = ['review_inbox', 'budget', 'projects_v2', 'expense_events', 'general_ledger', 'payroll', 'contact_import', 'list_export', 'saved_items', 'business_papers'];
const PEOPLE: Array<[string, HostedProfile]> = [
  ['an owner', profile({ role: 'OWNER', owned: true, type: 'BUSINESS', team: true })],
  ['the owner of a business without a team', profile({ owned: true, type: 'BUSINESS' })],
  ['a bookkeeper', profile({ role: 'BOOKKEEPER' })],
  ['a submitter', profile({ role: 'SUBMITTER' })],
  ['You, with customers and projects', profile({ type: 'PERSONAL', isPersonalDefault: true, owned: true })],
  ['another Personal', profile({ type: 'PERSONAL', owned: true })],
];

describe('every route of a profile', () => {
  const router = createPortalRouter(createPortalQueryClient(), createMemoryHistory());
  const paths = Object.keys(router.routesByPath).filter((path) => path.startsWith('/p/$profileId'));

  it.each(paths)('%s lights a place, or is the person’s Settings', (path) => {
    const concrete = path.replace('$profileId', 'x').replace('$editId', 'x').replace(/\$\w+/g, 'y');
    expect(placeOf(concrete) !== null || NO_PLACE.has(concrete.split('/')[3] ?? ''), `${path} is in no place`).toBe(true);
  });
});

describe.each(PEOPLE)('%s', (_who, open) => {
  const account = me([open]);
  account.user.features = FEATURES;
  const places = placesFor({ profile: open, features: FEATURES, records: { customers: true, projects: true } }).flatMap((section) => section.places).map((place) => placePath(open.id, place));
  const rows = profilePageRows(account, open, { writable: true, invoicing: true, issuing: true });

  it('still reaches every page of the pill and the ✦ menu', () => {
    const before = [...destinationsFor(open).map((d) => destinationPath(open.id, d.key)), ...specialItems(open, FEATURES).filter((item) => item.id !== 'reports').map((item) => specialPath(open.id, item.id))];
    for (const path of before) expect(places, path).toContain(path);
    // Reports was the account-level page; it opens from the profile's own Reports now, which a submitter's role does not have
    if (navKindOf(open) !== 'submitter') expect(places).toContain(`/p/${open.id}/reports`);
  });

  it('still reaches To review and Statements where the role has them', () => {
    if (navKindOf(open) === 'submitter') return;
    expect(places.some((path) => path.endsWith('/review') || path.endsWith('/waiting'))).toBe(true);
    expect(places.some((path) => path.endsWith('/statements'))).toBe(true);
  });

  it('finds every row of the profile’s settings on Business, or in Settings where there is no Business', () => {
    const cards = businessCards(rows, true).flatMap((group) => group.cards);
    for (const row of rows) expect(cards).toContain(row.kind === 'team' ? 'team' : row.id);
    expect(places.some((path) => path.endsWith('/business'))).toBe(navKindOf(open) === 'business');
  });
});

describe('businessCards', () => {
  it('has a group for every section a profile can have', () => {
    const all = businessCards([...PROFILE_SECTIONS.map((id) => ({ kind: 'section' as const, id })), { kind: 'team' }], true, true).flatMap((group) => group.cards);
    expect([...all].sort()).toEqual([...PROFILE_SECTIONS, 'team', 'priceList', 'copies'].sort());
  });
  it('drops an empty group and a price list the server has off', () => {
    expect(businessCards([{ kind: 'section', id: 'details' }], false)).toEqual([{ group: 'business', cards: ['details'] }]);
  });
});

describe('navSwitchTarget', () => {
  const business = profile({ id: ORG_B, role: 'OWNER' });
  const go = (path: string, target: HostedProfile = business, features = FEATURES) => navSwitchTarget(path, target, features);
  it.each([
    ['', ''],
    ['/budget', '/budget'],
    ['/projects', '/projects'],
    ['/projects/x', '/projects'],
    ['/events/x', '/events'],
    ['/clients/x', '/clients'],
    ['/vendors/x', '/suppliers'],
    ['/conversions', '/conversions'],
    ['/review', '/waiting'],
    ['/waiting', '/waiting'],
    ['/expenses/statements/x', '/statements'],
    ['/statements/x', '/statements'],
    ['/documents/issued/x', '/owed'],
    ['/business', '/business'],
    ['/firm/vat', '/firm/vat'],
    ['/price-list', '/price-list'],
    [`/profiles/${ORG_A}/brand`, `/profiles/${ORG_B}/brand`],
    ['/settings/plan', '/settings/plan'],
  ])('keeps the place: %s → %s', (from, to) => {
    expect(go(`/p/${ORG_A}${from}`)).toBe(`/p/${ORG_B}${to}`);
  });
  it('keeps Reports from the page of every business', () => {
    expect(go('/reports')).toBe(`/p/${ORG_B}/reports`);
  });
  it('goes Home where the other profile has no such place', () => {
    const personal = profile({ id: ORG_B, type: 'PERSONAL' });
    expect(go(`/p/${ORG_A}/business`, personal)).toBe(`/p/${ORG_B}`);
    expect(go(`/p/${ORG_A}/profiles/${ORG_A}/brand`, personal)).toBe(`/p/${ORG_B}`);
    expect(go(`/p/${ORG_A}/budget`, profile({ id: ORG_B, role: 'SUBMITTER' }))).toBe(`/p/${ORG_B}`);
    expect(go(`/p/${ORG_A}/budget`, business, [])).toBe(`/p/${ORG_B}`);
    expect(go('/client-books')).toBe(`/p/${ORG_B}`);
    const you = profile({ id: ORG_B, type: 'PERSONAL', isPersonalDefault: true });
    for (const path of ['/cheques', '/quotes', '/vendors/x', '/unassigned', '/clients/x', '/business']) expect(go(`/p/${ORG_A}${path}`, you), path).toBe(`/p/${ORG_B}`);
    for (const path of ['/expenses', '/owed', '/budget', '/reports', '/statements']) expect(go(`/p/${ORG_A}${path}`, you), path).toBe(`/p/${ORG_B}${path}`);
  });
  it('keeps Team on a business whose team Malafat manages (MUT-2618)', () => {
    expect(go(`/p/${ORG_A}/firm`, profile({ id: ORG_B, managedInMalafat: true }))).toBe(`/p/${ORG_B}/firm`);
  });

  it('opens Business instead of a team the other business does not have', () => {
    expect(go(`/p/${ORG_A}/firm/close`, profile({ id: ORG_B }))).toBe(`/p/${ORG_B}/business`);
  });
});

describe('where Back goes', () => {
  const walk = (...hrefs: string[]) => hrefs.reduce<CameFrom>(moved, { last: null, from: {} });
  const A = `/p/${ORG_A}`;
  it('is the page left for Settings, its filters kept', () => {
    expect(walk(`${A}/owed?view=received`, `${A}/settings`, `${A}/settings/plan`).from.settings).toBe(`${A}/owed?view=received`);
  });
  it('is Business for a page opened from Business', () => {
    expect(walk(`${A}/business`, `${A}/profiles/${ORG_A}/brand`, `${A}/profiles/${ORG_A}/owners`).from.profile).toBe(`${A}/business`);
  });
  it('never goes round between the two', () => {
    const state = walk(`${A}/business`, `${A}/profiles/${ORG_A}/brand`, `${A}/settings`, `${A}/profiles/${ORG_A}/brand`);
    expect(state.from).toEqual({ profile: `${A}/business`, settings: `${A}/profiles/${ORG_A}/brand` });
  });
  it('is unknown on a cold start', () => {
    expect(walk(`${A}/settings`).from).toEqual({});
  });
});
