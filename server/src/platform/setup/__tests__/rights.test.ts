import { describe, expect, it } from 'vitest';
import { PARTNER_APPS, partnerMayHold } from '../../partner-apps.js';
import { INTEGRATION_PROVIDERS } from '../../partner-apps.js';
import { confirmedStrongly } from '../confirm.js';
import { appRights, narrowed, NO_RIGHTS, personRights, SETUP_PERMISSIONS, type SetupFacts, type SetupPermission, type SetupRights } from '../rights.js';

/** MUT-2505: the rights table (docs/bar-116/plan.md §2), one case per person, then every app over each. */
const nobody: SetupFacts = { owner: false, mainOwner: false, role: null, teamAdmin: false, peopleEditor: false };
const person = (facts: Partial<SetupFacts>) => personRights({ ...nobody, ...facts });

// business read/edit/taxNumbers/papers/ownerId · people read/edit/reveal · money read/edit/bank/signature
const flat = (r: SetupRights | null) =>
  r === null
    ? 'none'
    : [
        ...[r.business.read, r.business.edit, r.business.taxNumbers, r.business.papers, r.business.ownerId].map(Number),
        '|',
        ...[r.people.read, r.people.edit, r.people.revealIdNumber].map(Number),
        '|',
        Number(r.money.read),
        Number(r.money.edit),
        r.money.bankDetails,
        Number(r.money.signatureAndStamp),
      ].join('');

const PEOPLE: [string, Partial<SetupFacts>, string][] = [
  ['the main owner', { owner: true, mainOwner: true, role: 'OWNER' }, '11111|111|11full1'],
  ['a co-owner', { owner: true, role: 'OWNER' }, '11110|111|11full1'],
  ['a team Admin with no MTB3A role', { teamAdmin: true }, '10000|110|00none0'],
  ['a bookkeeper', { role: 'BOOKKEEPER' }, '10100|100|10last40'],
  ['a bookkeeper who is a team Admin', { role: 'BOOKKEEPER', teamAdmin: true }, '10100|110|10last40'],
  ['a submitter', { role: 'SUBMITTER' }, '10000|000|00none0'],
  ['a submitter who is a team Admin', { role: 'SUBMITTER', teamAdmin: true }, '10000|110|00none0'],
  ['an operator firm’s OWNER member who does not own it', { role: 'OWNER' }, '10100|100|10last40'],
  ['an HR manager an app named', { peopleEditor: true }, '00000|110|00none0'],
  ['an HR manager who is a submitter', { role: 'SUBMITTER', peopleEditor: true }, '10000|110|00none0'],
  ['an HR manager who is a bookkeeper', { role: 'BOOKKEEPER', peopleEditor: true }, '10100|110|10last40'],
];

describe('a person’s rights', () => {
  it.each(PEOPLE)('%s', (_who, facts, expected) => {
    expect(flat(person(facts))).toBe(expected);
  });

  it('someone with no part in the business has none at all (a team Member included)', () => {
    expect(person({})).toBeNull();
  });
});

const ALL = () => true;
const only =
  (...held: SetupPermission[]) =>
  (p: SetupPermission) =>
    held.includes(p);
const appHolds = (provider: (typeof INTEGRATION_PROVIDERS)[number]) => (p: SetupPermission) => partnerMayHold(provider, 'service', p);

describe('every person through every app', () => {
  const pairs = PEOPLE.flatMap(([who, facts]) => INTEGRATION_PROVIDERS.map((app) => [who, app, facts] as const));

  it.each(pairs)('%s through %s is never wider than the person, nor than the app', (_who, app, facts) => {
    const own = person(facts)!;
    const through = narrowed(own, appHolds(app));
    for (const section of ['business', 'people', 'money'] as const) {
      for (const [right, value] of Object.entries(through[section])) {
        if (typeof value === 'boolean') expect(value && !(own[section] as Record<string, unknown>)[right]).toBe(false);
      }
    }
    const holds = appHolds(app);
    if (!holds('business:write')) expect(through.business.edit).toBe(false);
    if (!holds('people:write')) expect(through.people.edit).toBe(false);
    if (!holds('money:write')) expect(through.money.edit).toBe(false);
    if (!holds('money:bank_details')) expect(through.money.bankDetails).not.toBe('full');
    expect(through.people.revealIdNumber).toBe(false);
    expect(through.business.ownerId).toBe(false);
  });

  it.each(PEOPLE)('the setup page holds every permission, so %s keeps their own rights', (_who, facts) => {
    expect(narrowed(person(facts)!, ALL)).toEqual(person(facts));
  });

  it('an app without a section’s permission is refused it even when the person is the owner', () => {
    const owner = person({ owner: true, mainOwner: true })!;
    expect(narrowed(owner, only('business:read', 'business:write')).money).toEqual(NO_RIGHTS.money);
    expect(narrowed(owner, only('money:read', 'money:write')).business).toEqual(NO_RIGHTS.business);
  });
});

describe('a connected app with no person', () => {
  it('reads the last 4 with money:read, the whole number only with money:bank_details, and changes nothing', () => {
    expect(appRights(only('money:read')).money).toEqual({ read: true, edit: false, bankDetails: 'last4', signatureAndStamp: false });
    expect(appRights(only('money:read', 'money:bank_details')).money.bankDetails).toBe('full');
    expect(appRights(only()).money).toEqual(NO_RIGHTS.money);
    expect(flat(appRights(ALL))).toBe('00000|000|10full0');
  });

  it('only Malafat and Mthool may read Money, and neither has the full number', () => {
    for (const app of INTEGRATION_PROVIDERS) {
      const granted = SETUP_PERMISSIONS.filter((p) => partnerMayHold(app, 'service', p)).filter((p) => p.startsWith('money:'));
      expect(granted).toEqual(app === 'MALAFAT' || app === 'MTHOOL' ? ['money:read'] : []);
      expect(PARTNER_APPS[app].grants.apiKey).not.toContain('money:read');
    }
  });
});

describe('confirmation', () => {
  const now = new Date('2026-12-28T12:00:00Z');
  const at = (secondsAgo: number) => new Date(now.getTime() - secondsAgo * 1000);
  const claims = (over: object) => ({ uid: 'u', email: null, emailVerified: false, authTime: at(60), authMethod: 'other' as const, ...over });

  it('a passkey or an emailed code, at most 10 minutes old', () => {
    expect(confirmedStrongly(claims({ authMethod: 'passkey' }), now)).toBe(true);
    expect(confirmedStrongly(claims({ secondFactor: 'email' }), now)).toBe(true);
    expect(confirmedStrongly(claims({ authMethod: 'passkey', authTime: at(599) }), now)).toBe(true);
    expect(confirmedStrongly(claims({ authMethod: 'passkey', authTime: at(601) }), now)).toBe(false);
  });

  it('a password, Google or an authenticator app does not confirm', () => {
    expect(confirmedStrongly(claims({}), now)).toBe(false);
    expect(confirmedStrongly(claims({ secondFactor: 'totp' }), now)).toBe(false);
    expect(confirmedStrongly(claims({ authMethod: 'passkey', authTime: null }), now)).toBe(false);
  });
});
