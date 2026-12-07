import { describe, expect, it } from 'vitest';
import { switchTarget } from '../profileSwitch';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const owner = { role: null } as const;
const firmOwner = { role: 'OWNER' } as const;
const submitter = { role: 'SUBMITTER' } as const;

/** MUT-1389 (AC3): picking a profile keeps the section when the target has it. */
describe('switchTarget', () => {
  it.each(['expenses', 'payments', 'owed', 'clients', 'receivables', 'documents', 'conversions', 'reports', 'check'])('keeps %s', (section) => {
    expect(switchTarget(`/p/${A}/${section}`, B, owner)).toBe(`/p/${B}/${section}`);
  });

  it('lands on home from home, and from anything outside a profile', () => {
    expect(switchTarget(`/p/${A}`, B, owner)).toBe(`/p/${B}`);
    expect(switchTarget(`/p/${A}/`, B, owner)).toBe(`/p/${B}`);
    expect(switchTarget('/reports', B, owner)).toBe(`/p/${B}`);
    expect(switchTarget('/client-books', B, owner)).toBe(`/p/${B}`);
  });

  it('falls back to the section list from a record or a sub-page, never the record', () => {
    expect(switchTarget(`/p/${A}/clients/c-1`, B, owner)).toBe(`/p/${B}/clients`);
    expect(switchTarget(`/p/${A}/receivables/r-1`, B, owner)).toBe(`/p/${B}/receivables`);
    expect(switchTarget(`/p/${A}/expenses/groups/g1`, B, owner)).toBe(`/p/${B}/expenses`);
    expect(switchTarget(`/p/${A}/expenses?from=2026-01-01`, B, owner)).toBe(`/p/${B}/expenses`);
  });

  it('keeps Firm only where the target has one, else home', () => {
    expect(switchTarget(`/p/${A}/firm`, B, firmOwner)).toBe(`/p/${B}/firm`);
    expect(switchTarget(`/p/${A}/firm`, B, owner)).toBe(`/p/${B}`);
    expect(switchTarget(`/p/${A}/firm/vat`, B, submitter)).toBe(`/p/${B}`);
  });

  it('offers a firm submitter Expenses only', () => {
    expect(switchTarget(`/p/${A}/expenses`, B, submitter)).toBe(`/p/${B}/expenses`);
    expect(switchTarget(`/p/${A}/clients`, B, submitter)).toBe(`/p/${B}`);
    expect(switchTarget(`/p/${A}/reports`, B, submitter)).toBe(`/p/${B}`);
  });

  it('never keeps the You pages or an unknown page', () => {
    expect(switchTarget(`/p/${A}/you/account`, B, owner)).toBe(`/p/${B}`);
    expect(switchTarget(`/p/${A}/you/sharing`, B, owner)).toBe(`/p/${B}`);
    expect(switchTarget(`/p/${A}/nonsense`, B, owner)).toBe(`/p/${B}`);
  });
});
