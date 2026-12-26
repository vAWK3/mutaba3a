import { describe, expect, it } from 'vitest';
import { summaryDoors, type SummaryReader } from '../business-summary/doors.js';

/** MUT-2617: the card-state doors, role by role. */
const business = { ownerUserId: 'u1', personalOwnerUserId: null, profileType: 'BUSINESS' as const, memberSyncAt: null };
const reader = (over: Partial<SummaryReader> = {}): SummaryReader => ({
  organization: business,
  business: true,
  firmRole: null,
  owned: true,
  reads: { expenses: true, issuing: true },
  on: { accountantAccess: true, payroll: true, businessPapers: true, priceList: true },
  ...over,
});
const open = (r: SummaryReader) => Object.entries(summaryDoors(r)).filter(([, v]) => v).map(([k]) => k);

describe('summaryDoors', () => {
  it('opens everything to an owner or co-owner', () => {
    expect(open(reader())).toEqual(['team', 'accountant', 'employees', 'details', 'papers', 'accounts', 'categories', 'priceList']);
  });
  it('gives a bookkeeper the team and the price list only', () => {
    expect(open(reader({ owned: false, firmRole: 'BOOKKEEPER' }))).toEqual(['team', 'priceList']);
  });
  it('gives a submitter and a Personal profile nothing', () => {
    expect(open(reader({ owned: false, firmRole: 'SUBMITTER' }))).toEqual([]);
    expect(open(reader({ business: false }))).toEqual([]);
  });
  it('gives a Malafat firm’s partner who owns nothing the team and the price list', () => {
    expect(open(reader({ owned: false, firmRole: 'OWNER', organization: { ...business, ownerUserId: null, memberSyncAt: new Date() } }))).toEqual(['team', 'priceList']);
  });
  it('closes what the server has off', () => {
    expect(open(reader({ on: { accountantAccess: false, payroll: false, businessPapers: false, priceList: false } }))).toEqual(['team', 'details', 'accounts', 'categories']);
  });
});
