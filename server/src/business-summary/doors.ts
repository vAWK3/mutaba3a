import { canCoOwn } from '../personal-profile.js';
import type { FirmRole } from '../auth/firm-roles.js';
import type { Organization } from '../repositories/ports.js';

/**
 * MUT-2617: which Business page cards a person may read a state for. Each mirrors the card's own rule in the portal and
 * the read it opens, so the summary never says something about a page the person can't open. Pure: every role is a test.
 */

export interface SummaryReader {
  organization: Pick<Organization, 'ownerUserId' | 'personalOwnerUserId' | 'profileType' | 'memberSyncAt'>;
  /** A business profile (the Business page is a business's). */
  business: boolean;
  firmRole: FirmRole | null;
  /** `ownsProfile`: an owner or co-owner. */
  owned: boolean;
  /** The session's read scopes that two of the cards' own reads ask for. */
  reads: { expenses: boolean; issuing: boolean };
  on: { accountantAccess: boolean; payroll: boolean; businessPapers: boolean; priceList: boolean };
}

export interface SummaryDoors {
  team: boolean;
  accountant: boolean;
  employees: boolean;
  details: boolean;
  papers: boolean;
  accounts: boolean;
  categories: boolean;
  priceList: boolean;
}

export function summaryDoors({ organization, business, firmRole, owned, reads, on }: SummaryReader): SummaryDoors {
  const open = business && firmRole !== 'SUBMITTER';
  const owner = open && owned;
  return {
    team: open && (firmRole !== null || organization.memberSyncAt !== null || (owned && canCoOwn(organization))),
    accountant: owner && on.accountantAccess,
    employees: owner && on.payroll && (firmRole === null || firmRole === 'OWNER'),
    details: owner,
    papers: owner && on.businessPapers,
    accounts: owner && reads.expenses,
    categories: owner && reads.expenses,
    priceList: open && on.priceList && reads.issuing,
  };
}
