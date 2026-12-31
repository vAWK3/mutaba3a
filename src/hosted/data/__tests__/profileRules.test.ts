import { describe, it, expect } from 'vitest';
import { canCreateProfile, changedFields, createdBy, isShared, mayMoveExpensesFrom, ownerActions, ownersSectionVisible, ownsItsRecords, profileEditability, profileKindKey, profileMarkOf, sharedWith } from '../profileRules';
import { canAddClient, incomeAffordancesFor } from '../incomeAffordances';
import { me, profile } from '../../__tests__/harness';

const firm = profile();
const writerNullFirm = profile({ writerOfRecord: null });
const builtIn = profile({ writerOfRecord: null, owned: true, type: 'PERSONAL', isPersonalDefault: true });
const ownedPersonal = profile({ writerOfRecord: null, owned: true, type: 'PERSONAL' });
const ownedBusiness = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS' });

describe('canCreateProfile (RU1)', () => {
  // A cap of 3, not 6: the portal must read the server's limit, never hard-code it.
  const withLimits = (ownedProfiles: number) => ({ ...me([]), limits: { ownedProfiles, maxOwnedProfiles: 3 } });

  it('allows a create below the cap', () => {
    expect(canCreateProfile(withLimits(2))).toBe(true);
  });

  it('refuses at or over the cap', () => {
    expect(canCreateProfile(withLimits(3))).toBe(false);
    expect(canCreateProfile(withLimits(4))).toBe(false);
  });
});

describe('profileEditability (RU2)', () => {
  it('marks a Malafat-fed profile read-only with the Malafat reason', () => {
    expect(profileEditability(firm)).toEqual({ editable: false, reason: 'MALAFAT' });
  });

  it('marks an operator-provisioned profile the user does not own read-only with the operator reason (MUT-300 D5)', () => {
    expect(profileEditability(writerNullFirm)).toEqual({ editable: false, reason: 'OPERATOR' });
  });

  it('lets the owner edit, and locks the type only on the built-in Personal profile', () => {
    expect(profileEditability(ownedBusiness)).toEqual({ editable: true, typeLocked: false });
    expect(profileEditability(ownedPersonal)).toEqual({ editable: true, typeLocked: false });
    expect(profileEditability(builtIn)).toEqual({ editable: true, typeLocked: true });
  });
});

describe('profileKindKey (RU3)', () => {
  it('names each of the five kinds', () => {
    expect(profileKindKey(firm)).toBe('hosted.shell.switcher.sourceMalafat');
    expect(profileKindKey(writerNullFirm)).toBe('hosted.shell.switcher.sourceExpensesOnly');
    expect(profileKindKey(builtIn)).toBe('hosted.profiles.kind.builtIn');
    expect(profileKindKey(ownedPersonal)).toBe('hosted.profiles.kind.personal');
    expect(profileKindKey(ownedBusiness)).toBe('hosted.profiles.kind.business');
  });
});

describe('changedFields (RU4)', () => {
  const current = { ...ownedPersonal, name: 'Side gigs', defaultCurrency: 'ILS' as const };

  it('sends only what changed, with the name trimmed', () => {
    expect(changedFields(current, { name: ' Side gigs ', defaultCurrency: 'USD', type: 'PERSONAL' })).toEqual({ defaultCurrency: 'USD' });
    expect(changedFields(current, { name: 'Studio', defaultCurrency: 'ILS', type: 'BUSINESS' })).toEqual({ name: 'Studio', type: 'BUSINESS' });
  });

  it('is empty when nothing changed', () => {
    expect(changedFields(current, { name: 'Side gigs', defaultCurrency: 'ILS', type: 'PERSONAL' })).toEqual({});
  });

  it('never sends a type for the built-in Personal profile', () => {
    expect(changedFields({ ...builtIn, name: 'Personal' }, { name: 'Personal', defaultCurrency: 'ILS', type: 'BUSINESS' })).toEqual({});
  });
});

describe('co-owners (MUT-373)', () => {
  const ME = '99999999-9999-4999-8999-999999999999';
  const BASEL = '11111111-1111-4111-8111-111111111111';
  const OMAR = '22222222-2222-4222-8222-222222222222';
  const owner = (userId: string, name: string | null, creator: boolean) => ({ userId, name, email: `${userId.slice(0, 4)}@studio.ps`, creator });
  const solo = profile({ ...ownedBusiness, owners: [owner(ME, 'Nour Haddad', true)] });
  const iCreated = profile({ ...ownedBusiness, owners: [owner(ME, 'Nour Haddad', true), owner(BASEL, 'Basel Sader', false)] });
  const iCoOwn = profile({ ...ownedBusiness, owners: [owner(BASEL, 'Basel Sader', true), owner(ME, 'Nour Haddad', false), owner(OMAR, null, false)] });

  it('names the other owners, never you, and falls back to their email (DR12)', () => {
    expect(sharedWith(solo, ME)).toBeNull();
    expect(sharedWith(iCreated, ME)).toEqual(['Basel Sader']);
    expect(sharedWith(iCoOwn, ME)).toEqual(['Basel Sader', '2222@studio.ps']);
    expect(sharedWith(firm, ME)).toBeNull();
  });

  it('lets the creator remove and a co-owner leave, nobody else (AD1, D3)', () => {
    expect(ownerActions(iCreated, ME)).toEqual({ canRemove: true, canLeave: false });
    expect(ownerActions(iCoOwn, ME)).toEqual({ canRemove: false, canLeave: true });
    expect(ownerActions(solo, ME)).toEqual({ canRemove: true, canLeave: false });
    expect(ownerActions(firm, ME)).toEqual({ canRemove: false, canLeave: false });
  });

  it('shows the Owners section on owned Business profiles only (AD5)', () => {
    expect(ownersSectionVisible(solo)).toBe(true);
    expect(ownersSectionVisible(builtIn)).toBe(false);
    expect(ownersSectionVisible(ownedPersonal)).toBe(false);
    expect(ownersSectionVisible(firm)).toBe(false);
  });

  it('keeps a shared profile Business (CO_OWNED) and says so at the type cards', () => {
    expect(isShared(iCreated)).toBe(true);
    expect(isShared(solo)).toBe(false);
  });


  it('knows who created a profile, and treats an older server’s owned profile as yours', () => {
    expect(createdBy(iCreated, ME)).toBe(true);
    expect(createdBy(iCoOwn, ME)).toBe(false);
    expect(createdBy({ ...ownedBusiness, owners: null }, ME)).toBe(true);
    expect(createdBy(firm, ME)).toBe(false);
  });
});

describe('mayMoveExpensesFrom (MUT-589, ADR-255)', () => {
  it('offers Move only to an owner of a profile Malafat does not feed', () => {
    expect(mayMoveExpensesFrom(builtIn)).toBe(true);
    expect(mayMoveExpensesFrom(ownedPersonal)).toBe(true);
    expect(mayMoveExpensesFrom(writerNullFirm)).toBe(false);
    expect(mayMoveExpensesFrom(firm)).toBe(false);
    expect(mayMoveExpensesFrom(profile({ writerOfRecord: 'MALAFAT', owned: true }))).toBe(false);
  });
});

describe('a firm Malafat feeds, owned by a partner (MUT-594, MUT-596)', () => {
  const firm = profile({ owned: true, managedInMalafat: true, writerOfRecord: 'MALAFAT', type: 'BUSINESS', firm: true, isPersonalDefault: false, access: { payments: 'read', capture: 'read-write', expenses: 'read-write' } });

  it('is owned for sharing, but its name, owners and records are Malafat’s', () => {
    expect(ownsItsRecords(firm)).toBe(false);
    expect(profileEditability(firm)).toEqual({ editable: false, reason: 'MALAFAT' });
    expect(ownersSectionVisible(firm)).toBe(false);
    expect(ownerActions(firm, 'anyone')).toEqual({ canRemove: false, canLeave: false });
    expect(mayMoveExpensesFrom(firm)).toBe(false);
  });

  it('offers no income and no new client, and says Malafat records it', () => {
    expect(incomeAffordancesFor(firm).kinds).toEqual([]);
    expect(canAddClient(firm)).toBe(false);
  });
});

describe("a person's own profile they connected to Malafat (MUT-61, MUT-596)", () => {
  it('stays theirs: its captures are offered', () => {
    const own = profile({ owned: true, managedInMalafat: false, writerOfRecord: 'MALAFAT', type: 'BUSINESS', isPersonalDefault: false });
    expect(ownsItsRecords(own)).toBe(true);
    expect(mayMoveExpensesFrom(own)).toBe(false);
  });
});

/** MUT-1389: the one mark beside a profile in the chip's sheet. */
describe('profileMarkOf', () => {
  const owner = { userId: 'u1', name: 'Nour', email: 'n@x.ps' };
  it('is Member for a firm where the person holds a role (not owned)', () => {
    expect(profileMarkOf(firm)).toBe('member');
  });
  it('is Co-owned when another owner shares it', () => {
    expect(profileMarkOf({ ...ownedBusiness, owners: [owner, { ...owner, userId: 'u2' }] })).toBe('coOwned');
  });
  it('is Personal for the built-in and for a Personal type', () => {
    expect(profileMarkOf(builtIn)).toBe('personal');
    expect(profileMarkOf(ownedPersonal)).toBe('personal');
  });
  it('is Yours for an owned Business profile nobody shares', () => {
    expect(profileMarkOf(ownedBusiness)).toBe('yours');
    expect(profileMarkOf({ ...ownedBusiness, owners: [owner] })).toBe('yours');
  });
});

describe('changedFields: the Owed VAT default (MUT-2028)', () => {
  const charging = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', income: { received: true, owed: true, customer: 'optional', owedVatDefault: false } });
  const base = { name: charging.name, defaultCurrency: charging.defaultCurrency, type: 'BUSINESS' as const };
  it('sends owedPricesIncludeVat only when it differs from the profile\'s setting', () => {
    expect(changedFields(charging, { ...base, owedVatIncluded: false })).toEqual({});
    expect(changedFields(charging, { ...base, owedVatIncluded: true })).toEqual({ owedPricesIncludeVat: true });
  });
  it('sends nothing where the profile charges no VAT', () => {
    const exempt = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', income: { received: true, owed: true, customer: 'optional', owedVatDefault: null } });
    expect(changedFields(exempt, { ...base, owedVatIncluded: true })).toEqual({});
  });
});

describe('MUT-1899: a Malafat-synced profile whose money MTB3A owns', () => {
  const synced = { managedInMalafat: true, writerOfRecord: null, owned: true, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'optional', owedNeedsMatter: false } } as const;
  it('its owner writes income and adds clients; matters stay Malafat’s (the picker offers no Add there)', () => {
    expect(incomeAffordancesFor(profile({ ...synced, moneyInMtb3a: true })).kinds).toEqual(['received', 'owed']);
    expect(canAddClient(profile({ ...synced, moneyInMtb3a: true }))).toBe(true);
  });
  it('not switched: nothing to write, as before', () => {
    expect(incomeAffordancesFor(profile({ ...synced, moneyInMtb3a: false })).kinds).toEqual([]);
    expect(canAddClient(profile({ ...synced, moneyInMtb3a: false }))).toBe(false);
  });
  it('a bookkeeper, who owns nothing, records Received and Owed and adds clients (ADR-815 d3)', () => {
    const bookkeeper = profile({ ...synced, owned: false, role: 'BOOKKEEPER', moneyInMtb3a: true });
    expect(incomeAffordancesFor(bookkeeper)).toMatchObject({ kinds: ['received', 'owed'], canSettle: true });
    expect(canAddClient(bookkeeper)).toBe(true);
  });
  it('anyone else on the firm writes nothing', () => {
    const submitter = profile({ ...synced, owned: false, role: 'SUBMITTER', moneyInMtb3a: true });
    expect(incomeAffordancesFor(submitter).kinds).toEqual([]);
    expect(canAddClient(submitter)).toBe(false);
  });
});
