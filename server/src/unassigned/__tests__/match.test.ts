import { describe, expect, it } from 'vitest';
import { vendorNameKey } from '../../vendors/keys.js';
import { matchFile, phoneKey, taxKey, type FileFacts, type MatchIndex, type MatchParty } from '../match.js';

const party = (kind: MatchParty['kind'], id: string, name: string, extra: Partial<MatchParty> = {}): MatchParty => ({ kind, id, name, taxNumber: null, phone: null, nameKeys: [vendorNameKey(name)], ...extra });
const file = (f: Partial<FileFacts>): FileFacts => ({ name: null, taxNumber: null, phone: null, direction: null, ...f });
const index = (parties: MatchParty[], extra: Partial<MatchIndex> = {}): MatchIndex => ({ parties, learned: [], filings: [], businesses: [], hereId: 'here', ...extra });

describe('MUT-2547: whose file is it', () => {
  it('compares a phone however it is written', () => {
    expect(phoneKey('052-123 4567')).toBe('521234567');
    for (const same of ['+972 52 123 4567', '00972521234567', '972-52-1234567', '٠٥٢١٢٣٤٥٦٧']) expect(phoneKey(same)).toBe('521234567');
    expect(phoneKey('04-6123456')).toBe(phoneKey('+972 4 612 3456'));
    expect(phoneKey('*2700')).toBeNull();
    expect(phoneKey(null)).toBeNull();
  });

  it('compares a tax number with or without its leading zeros', () => {
    expect(taxKey('012345678')).toBe(taxKey('12345678'));
    expect(taxKey('123')).toBeNull();
    expect(taxKey('000000000')).toBeNull();
  });

  it('a tax number beats a phone, and a phone beats a name', () => {
    const byTax = party('CUSTOMER', 'tax', 'Nour Books', { taxNumber: '514 123 456' });
    const byPhone = party('CUSTOMER', 'phone', 'Gulf Feed', { phone: '+972521234567' });
    const byName = party('SUPPLIER', 'name', 'Al Amal');
    const facts = file({ name: 'Al Amal Ltd', taxNumber: '514123456', phone: '052-1234567' });
    expect(matchFile(facts, index([byName, byPhone, byTax])).suggestion).toMatchObject({ id: 'tax', reason: 'TAX_NUMBER' });
    expect(matchFile(facts, index([byName, byPhone])).suggestion).toMatchObject({ id: 'phone', reason: 'PHONE' });
    expect(matchFile(facts, index([byName])).suggestion).toMatchObject({ id: 'name', kind: 'SUPPLIER', reason: 'NAME' });
    expect(matchFile(facts, index([byName, byPhone, byTax])).matches.map((m) => m.id)).toEqual(['tax', 'phone', 'name']);
  });

  it('two that fit equally: none, and it says so; a weaker clue never breaks the tie', () => {
    const a = party('CUSTOMER', 'a', 'Rami', { phone: '0521234567' });
    const b = party('CUSTOMER', 'b', 'Dana', { phone: '052 1234567' });
    const out = matchFile(file({ name: 'Rami', phone: '0521234567' }), index([a, b]));
    expect(out.suggestion).toBeNull();
    expect(out.none).toBe('TIE');
    expect(out.matches.map((m) => m.id).sort()).toEqual(['a', 'b']);
  });

  it('a customer and a supplier that fit equally are told apart by a known direction only', () => {
    const both = [party('CUSTOMER', 'c', 'Haddad', { taxNumber: '514123456' }), party('SUPPLIER', 's', 'Haddad', { taxNumber: '514123456' })];
    expect(matchFile(file({ taxNumber: '514123456' }), index(both)).none).toBe('TIE');
    expect(matchFile(file({ taxNumber: '514123456', direction: 'IN' }), index(both)).suggestion).toMatchObject({ id: 'c' });
    expect(matchFile(file({ taxNumber: '514123456', direction: 'OUT' }), index(both)).suggestion).toMatchObject({ id: 's' });
  });

  it('what was assigned before suggests it again, with how many times', () => {
    const c = party('CUSTOMER', 'c', 'Gulf Feed Company');
    const learned = [{ customerId: 'c', name: 'G.F. Trading', taxNumber: null }, { customerId: 'c', name: 'GF Trading', taxNumber: null }];
    expect(matchFile(file({ name: 'gf trading' }), index([c], { learned })).suggestion).toMatchObject({ id: 'c', reason: 'ASSIGNED_BEFORE', count: 2 });
    expect(matchFile(file({ name: 'gf trading' }), index([], { learned })).suggestion).toBeNull();
  });

  it('a near-name is offered in the picker, never suggested', () => {
    const out = matchFile(file({ name: 'Gulf Fed' }), index([party('CUSTOMER', 'c', 'Gulf Feed')]));
    expect(out).toMatchObject({ suggestion: null, none: 'NO_MATCH', matches: [{ id: 'c', reason: null }] });
  });

  it('suggests another business only when the person files the name there and nowhere else', () => {
    const businesses = [{ id: 'you', name: 'You' }, { id: 'shop', name: 'Shop' }];
    const filings = [{ profileId: 'you', vendorKey: 'netflix' }];
    expect(matchFile(file({ name: 'Netflix' }), index([], { filings, businesses })).suggestion).toEqual({ kind: 'BUSINESS', id: 'you', name: 'You', reason: 'FILED_THERE', count: null });
    expect(matchFile(file({ name: 'Netflix' }), index([], { filings: [...filings, { profileId: 'shop', vendorKey: 'netflix' }], businesses })).none).toBe('TIE');
    expect(matchFile(file({ name: 'Netflix' }), index([], { filings, businesses: [] })).suggestion).toBeNull();
    expect(matchFile(file({ name: 'Netflix' }), index([], { filings: [{ profileId: 'here', vendorKey: 'netflix' }], businesses })).suggestion).toBeNull();
  });

  it('nothing read is said apart from nobody found', () => {
    expect(matchFile(file({}), index([party('CUSTOMER', 'c', 'Rami')])).none).toBe('NOTHING_READ');
    expect(matchFile(file({ name: 'Zzz' }), index([party('CUSTOMER', 'c', 'Rami')])).none).toBe('NO_MATCH');
  });
});
