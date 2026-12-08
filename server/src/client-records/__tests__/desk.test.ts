import { describe, expect, it } from 'vitest';
import { changedByClientOf } from '../desk.js';

const T = (h: number) => new Date(Date.UTC(2026, 11, 8, h));
const change = (h: number, by: 'OWNER' | 'ACCOUNTANT') => ({ at: T(h).toISOString(), by });

describe('changedByClientOf', () => {
  it('names the owner’s changes after the accountant last opened the client', () => {
    const changes = { businessType: change(10, 'OWNER'), legalName: change(8, 'OWNER'), companyNumber: change(11, 'ACCOUNTANT') };
    expect(changedByClientOf(changes, T(9), T(1))).toEqual(['businessType']);
  });
  it('never opened: only changes after the accountant took the client on', () => {
    const changes = { businessType: change(10, 'OWNER'), legalName: change(2, 'OWNER') };
    expect(changedByClientOf(changes, null, T(5))).toEqual(['businessType']);
  });
  it('nothing when there are no changes or none are the owner’s', () => {
    expect(changedByClientOf({}, null, null)).toEqual([]);
    expect(changedByClientOf({ legalName: change(10, 'ACCOUNTANT') }, T(1), T(0))).toEqual([]);
  });
});
