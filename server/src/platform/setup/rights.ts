import type { MembershipRole } from '../../repositories/ports.js';

/**
 * MUT-2505 (BAR-116 rights table, docs/bar-116/plan.md §2): what a person may see and change on one business's setup,
 * per section. The table is data and this file is pure: the door gathers the facts, every setup route asks here.
 *
 * A person's facts add up (a bookkeeper who is also a team Admin gets the higher of the two, field by field), and an
 * app's permissions only ever take away from the result: an app narrows, never widens.
 */
export const SETUP_PERMISSIONS = [
  'business:read',
  'business:write',
  'people:read',
  'people:write',
  'money:read',
  'money:write',
  'money:bank_details',
  'papers:read',
  'people:id_number',
  'business:owner_id',
] as const;
export type SetupPermission = (typeof SETUP_PERMISSIONS)[number];

/** The page's own provider: a first-party caller with no connection row, which reaches only `…/setup`. */
export const SETUP_PAGE_PROVIDER = 'SETUP';

export type BankDetailsView = 'full' | 'last4' | 'none';

export interface SetupRights {
  /** `editNames`: the names per language and the logo (MUT-2891); true wherever `edit` is. */
  business: { read: boolean; edit: boolean; editNames: boolean; taxNumbers: boolean; papers: boolean; ownerId: boolean };
  people: { read: boolean; edit: boolean; revealIdNumber: boolean };
  money: { read: boolean; edit: boolean; bankDetails: BankDetailsView; signatureAndStamp: boolean };
}

/** Who the person is on this business. */
export interface SetupFacts {
  /** `ownsProfile`: the creator or a co-owner (MUT-373), and a Malafat firm's partners (MUT-594). */
  owner: boolean;
  /** The one owner first among them (`mainOwnerOf`): the only one who edits their own ID number. */
  mainOwner: boolean;
  /** Their MTB3A role on the business; null when they have none (or no MTB3A account). */
  role: MembershipRole | null;
  /** ACTIVE Admin of the business's team. */
  teamAdmin: boolean;
  /** MUT-2891: that Admin of a business the Team service keeps, asking from the setup page. */
  teamNamesAdmin?: boolean;
  /** A connected app named them as a person who manages employees (Mthool's HR manager, Basel 2026-12-28). */
  peopleEditor: boolean;
}

const NO_BUSINESS: SetupRights['business'] = { read: false, edit: false, editNames: false, taxNumbers: false, papers: false, ownerId: false };
const NO_PEOPLE: SetupRights['people'] = { read: false, edit: false, revealIdNumber: false };
const NO_MONEY: SetupRights['money'] = { read: false, edit: false, bankDetails: 'none', signatureAndStamp: false };

export const NO_RIGHTS: SetupRights = { business: NO_BUSINESS, people: NO_PEOPLE, money: NO_MONEY };

/** One row of the table per thing a person can be. */
export const RIGHTS_TABLE = {
  owner: {
    business: { read: true, edit: true, editNames: true, taxNumbers: true, papers: true, ownerId: false },
    people: { read: true, edit: true, revealIdNumber: true },
    money: { read: true, edit: true, bankDetails: 'full', signatureAndStamp: true },
  },
  teamAdmin: {
    business: { ...NO_BUSINESS, read: true },
    people: { read: true, edit: true, revealIdNumber: false },
    money: NO_MONEY,
  },
  bookkeeper: {
    business: { ...NO_BUSINESS, read: true, taxNumbers: true },
    people: { read: true, edit: false, revealIdNumber: false },
    money: { read: true, edit: false, bankDetails: 'last4', signatureAndStamp: false },
  },
  submitter: {
    business: { ...NO_BUSINESS, read: true },
    people: NO_PEOPLE,
    money: NO_MONEY,
  },
  // Employees only: nothing of Business, and Money stays refused.
  peopleEditor: {
    business: NO_BUSINESS,
    people: { read: true, edit: true, revealIdNumber: false },
    money: NO_MONEY,
  },
} as const satisfies Record<string, SetupRights>;
export type SetupRow = keyof typeof RIGHTS_TABLE;

/** The table's rows that apply to this person. An OWNER member who does not own the profile (an operator's firm) reads as a bookkeeper. */
export function rowsOf(facts: SetupFacts): SetupRow[] {
  const rows: SetupRow[] = [];
  if (facts.owner) rows.push('owner');
  else if (facts.role === 'SUBMITTER') rows.push('submitter');
  else if (facts.role !== null) rows.push('bookkeeper');
  if (facts.teamAdmin) rows.push('teamAdmin');
  if (facts.peopleEditor) rows.push('peopleEditor');
  return rows;
}

const BANK_ORDER: readonly BankDetailsView[] = ['none', 'last4', 'full'];

function widest(a: SetupRights, b: SetupRights): SetupRights {
  return {
    business: { read: a.business.read || b.business.read, edit: a.business.edit || b.business.edit, editNames: a.business.editNames || b.business.editNames, taxNumbers: a.business.taxNumbers || b.business.taxNumbers, papers: a.business.papers || b.business.papers, ownerId: a.business.ownerId || b.business.ownerId },
    people: { read: a.people.read || b.people.read, edit: a.people.edit || b.people.edit, revealIdNumber: a.people.revealIdNumber || b.people.revealIdNumber },
    money: {
      read: a.money.read || b.money.read,
      edit: a.money.edit || b.money.edit,
      bankDetails: BANK_ORDER[Math.max(BANK_ORDER.indexOf(a.money.bankDetails), BANK_ORDER.indexOf(b.money.bankDetails))]!,
      signatureAndStamp: a.money.signatureAndStamp || b.money.signatureAndStamp,
    },
  };
}

/** The person's rights on the business, before any app narrows them. Null: they have no part in it. */
export function personRights(facts: SetupFacts): SetupRights | null {
  const rows = rowsOf(facts);
  if (rows.length === 0) return null;
  const rights = rows.map((row): SetupRights => RIGHTS_TABLE[row]).reduce(widest, NO_RIGHTS);
  // Basel 2026-12-27: the owner's own ID number is the main owner's alone, never a co-owner's.
  return { ...rights, business: { ...rights.business, editNames: rights.business.editNames || Boolean(facts.teamNamesAdmin), ownerId: facts.owner && facts.mainOwner } };
}

/** What is left of a person's rights through an app holding `held`. */
export function narrowed(rights: SetupRights, held: (permission: SetupPermission) => boolean): SetupRights {
  const business = held('business:read');
  const people = held('people:read');
  const money = held('money:read');
  return {
    business: {
      read: rights.business.read && business,
      edit: rights.business.edit && business && held('business:write'),
      editNames: rights.business.editNames && business && held('business:write'),
      taxNumbers: rights.business.taxNumbers && business,
      papers: rights.business.papers && business && held('papers:read'),
      ownerId: rights.business.ownerId && business && held('business:owner_id'),
    },
    people: {
      read: rights.people.read && people,
      edit: rights.people.edit && people && held('people:write'),
      revealIdNumber: rights.people.revealIdNumber && people && held('people:id_number'),
    },
    money: {
      read: rights.money.read && money,
      edit: rights.money.edit && money && held('money:write'),
      bankDetails: !money || rights.money.bankDetails === 'none' ? 'none' : held('money:bank_details') ? rights.money.bankDetails : 'last4',
      signatureAndStamp: rights.money.signatureAndStamp && money,
    },
  };
}

/** A connected app reading with its service token and no person: what its own permissions open, and it changes nothing. */
export function appRights(held: (permission: SetupPermission) => boolean): SetupRights {
  const money = held('money:read');
  return { ...NO_RIGHTS, money: { read: money, edit: false, bankDetails: !money ? 'none' : held('money:bank_details') ? 'full' : 'last4', signatureAndStamp: false } };
}
