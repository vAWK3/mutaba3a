import { describe, expect, it } from 'vitest';
import type { LedgerAccount } from '../../general-ledger/reader.js';
import type { JournalEntry } from '../../jurisdictions/il/uniform-file/journal.js';
import { cardMapView, missingCards, templateFor, type MovementTypes } from '../card-map.js';

const acc = (key: string, group: LedgerAccount['group']): LedgerAccount => ({ key, group, names: { ar: key, en: key, he: key } });
const ACCOUNTS: LedgerAccount[] = [acc('CASH', 'money'), acc('INC1800', 'income'), acc('VATOUT', 'vat'), acc('0', 'customers'), acc('abc', 'customers'), acc('EXP1', 'expenses')];

const entry = (type: number, ...accounts: string[]): JournalEntry => ({
  date: '2026-12-01',
  enteredAt: new Date('2026-12-01T10:00:00Z'),
  label: 'x',
  ref: { number: '1', type },
  base: null,
  details: '',
  lines: accounts.map((account, i) => ({ account, side: i === 0 ? 'D' : 'C', minor: 100n })),
});

const NO_TYPES: MovementTypes = { expense: null, document: null, creditNote: null };
const ALL_TYPES: MovementTypes = { expense: '10', document: '20', creditNote: '30' };

describe('templateFor', () => {
  it('a company is double-entry, a licensed or exempt dealer one-sided, an override wins', () => {
    expect(templateFor('COMPANY', null)).toBe('DOUBLE');
    expect(templateFor('LICENSED', null)).toBe('ONE_SIDED');
    expect(templateFor('EXEMPT', null)).toBe('ONE_SIDED');
    expect(templateFor('PARTNERSHIP', null)).toBe('ONE_SIDED');
    expect(templateFor('NONPROFIT', null)).toBeNull();
    expect(templateFor(null, null)).toBeNull();
    expect(templateFor('COMPANY', 'ONE_SIDED')).toBe('ONE_SIDED');
    expect(templateFor(null, 'DOUBLE')).toBe('DOUBLE');
  });
});

describe('cardMapView', () => {
  it('lists every account with its card or null, and a new account shows unmapped', () => {
    const view = cardMapView(ACCOUNTS, new Map([['CASH', '1100']]), { override: null, movementTypes: NO_TYPES, businessType: 'COMPANY' });
    expect(view.accounts.find((a) => a.key === 'CASH')?.cardCode).toBe('1100');
    expect(view.accounts.filter((a) => a.cardCode === null).map((a) => a.key)).toEqual(['INC1800', 'VATOUT', '0', 'abc', 'EXP1']);
    expect(view.accounts[0]).toMatchObject({ names: { ar: 'CASH', en: 'CASH', he: 'CASH' }, group: 'money' });
    expect(view).toMatchObject({ templateOverride: null, template: 'DOUBLE', movementTypes: NO_TYPES });
  });

  it('a card kept for an account that no longer exists is not listed', () => {
    const view = cardMapView(ACCOUNTS, new Map([['GONE', '9']]), { override: 'DOUBLE', movementTypes: NO_TYPES, businessType: null });
    expect(view.accounts.some((a) => a.key === 'GONE')).toBe(false);
    expect(view.templateOverride).toBe('DOUBLE');
    expect(view.template).toBe('DOUBLE');
  });
});

describe('missingCards', () => {
  const base = { accounts: ACCOUNTS, movementTypes: ALL_TYPES, format: 'movein' as const };

  it('lists the accounts the lines use that have no card, sorted and unique', () => {
    const entries = [entry(305, 'CASH', 'INC1800', 'VATOUT'), entry(305, 'CASH', 'INC1800')];
    expect(missingCards({ ...base, entries, cards: new Map([['CASH', '1']]) })).toEqual(['INC1800', 'VATOUT']);
  });

  it('empty = ready', () => {
    const entries = [entry(305, 'CASH', 'INC1800')];
    expect(missingCards({ ...base, entries, cards: new Map([['CASH', '1'], ['INC1800', '2']]) })).toEqual([]);
  });

  it('a per-customer key falls back to the generic customer card; neither mapped = the generic one is missing', () => {
    const entries = [entry(400, 'CASH', 'abc')];
    const cash = ['CASH', '1'] as const;
    expect(missingCards({ ...base, entries, cards: new Map([cash]) })).toEqual(['0']);
    expect(missingCards({ ...base, entries, cards: new Map([cash, ['0', '5']]) })).toEqual([]);
    expect(missingCards({ ...base, entries, cards: new Map([cash, ['abc', '6']]) })).toEqual([]);
  });

  it('the generic customer is required only when a line uses a customer', () => {
    expect(missingCards({ ...base, entries: [entry(305, 'CASH', 'INC1800')], cards: new Map([['CASH', '1'], ['INC1800', '2']]) })).toEqual([]);
    expect(missingCards({ ...base, entries: [entry(400, 'CASH', '0')], cards: new Map([['CASH', '1']]) })).toEqual(['0']);
  });

  it('an account the profile no longer has is still reported when a line uses it', () => {
    expect(missingCards({ ...base, entries: [entry(305, 'CASH', 'EXPOLD')], cards: new Map([['CASH', '1']]) })).toEqual(['EXPOLD']);
  });

  it('a movement type is missing per kind used, only for a format that needs it', () => {
    const entries = [entry(0, 'EXP1', 'CASH'), entry(305, 'CASH', 'INC1800'), entry(330, 'INC1800', 'CASH')];
    const cards = new Map([['EXP1', '1'], ['CASH', '2'], ['INC1800', '3']]);
    expect(missingCards({ ...base, entries, cards, movementTypes: NO_TYPES })).toEqual(['MOVEMENT_TYPE:creditNote', 'MOVEMENT_TYPE:document', 'MOVEMENT_TYPE:expense']);
    expect(missingCards({ ...base, entries, cards, movementTypes: { ...ALL_TYPES, document: '  ' } })).toEqual(['MOVEMENT_TYPE:document']);
    expect(missingCards({ ...base, entries, cards, movementTypes: NO_TYPES, format: 'excel' })).toEqual([]);
    expect(missingCards({ ...base, entries: [entry(305, 'CASH', 'INC1800')], cards, movementTypes: NO_TYPES })).toEqual(['MOVEMENT_TYPE:document']);
  });
});
