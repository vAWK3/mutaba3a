import { describe, expect, it } from 'vitest';
import { changedByClientOf, rangesAreDefault, registrationOf, sortRows } from '../clientIdentityRules';

const client = (over: Record<string, unknown> = {}) => over as never;

describe('clientIdentityRules (MUT-1412)', () => {
  it('shows the company number, else the ID as its last four, else nothing', () => {
    expect(registrationOf(client({ identity: { companyNumber: '516123452', idLast4: '1234' } }))).toEqual({ value: '516123452', field: 'companyNumber' });
    expect(registrationOf(client({ identity: { companyNumber: null, idLast4: '6782' } }))).toEqual({ value: '•••••6782', field: 'idNumber' });
    expect(registrationOf(client({ identity: null }))).toEqual({ value: null, field: null });
    expect(registrationOf(null)).toEqual({ value: null, field: null });
  });

  it('reads the fields a client changed, empty when nothing is readable', () => {
    expect([...changedByClientOf(client({ identity: { changedByClient: ['idNumber'] } }))]).toEqual(['idNumber']);
    expect(changedByClientOf(client({ identity: null })).size).toBe(0);
  });

  it('sorts by number (numbered first) then name, and keeps the desk order for urgency', () => {
    const rows = [
      { name: 'Zed', client: { clientNumber: null } },
      { name: 'Bee', client: { clientNumber: 204 } },
      { name: 'Ann', client: { clientNumber: 105 } },
      { name: 'Cat', client: { clientNumber: null } },
    ];
    expect(sortRows(rows, 'number').map((r) => r.name)).toEqual(['Ann', 'Bee', 'Cat', 'Zed']);
    expect(sortRows(rows, 'name').map((r) => r.name)).toEqual(['Ann', 'Bee', 'Cat', 'Zed']);
    expect(sortRows(rows, 'urgency').map((r) => r.name)).toEqual(['Zed', 'Bee', 'Ann', 'Cat']);
  });

  it('knows when the ranges in force are the defaults', () => {
    const r = (s: number) => ({ start: s, end: s + 99 });
    const ranges = { COMPANY: r(100), LICENSED: r(200), EXEMPT: r(300), PARTNERSHIP: r(400), NONPROFIT: r(500), OTHER: r(600) };
    expect(rangesAreDefault({ ranges, defaults: ranges })).toBe(true);
    expect(rangesAreDefault({ ranges: { ...ranges, OTHER: r(700) }, defaults: ranges })).toBe(false);
  });
});
