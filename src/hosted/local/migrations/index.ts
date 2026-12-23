import { CURRENT_STORE_SNAPSHOT_VERSION, type LocalSnapshotMaps } from '../../../../server/src/repositories/memory.js';
import type { AgreementRecord, ChequeRecord, CreditRecord, CustomerRecord, ExpenseCategoryRecord, ExpenseReceiptRecord, ExpenseRecord, FeeProposalRecord, GroupProjectRecord, IntegrationRecord, MembershipRecord, Organization, PaymentAccountRecord, PaymentAccountTransferFields, PaymentRecord, ProjectRecord, ReceivableRecord, SupplementRecord, UserRecord, VendorRecord } from '../../../../server/src/repositories/ports.js';
import { backfillReceivableNumbers } from '../../../../server/src/payments/numbering.js';
import { groupsToProjects } from '../../../../server/src/projects/groups-to-projects.js';
import { projectsSignedOut } from '../projectsSwitch.js';

/**
 * The portal's local-mode migrations key off `CURRENT_STORE_SNAPSHOT_VERSION`
 * (`memory.ts`'s own docblock: "the portal's local-mode migrations (Phase B)
 * key off it") rather than keeping a second counter here — one number for
 * "what shape is a `LocalSnapshot`," not two that could drift apart.
 */
export const LOCAL_FORMAT_VERSION = CURRENT_STORE_SNAPSHOT_VERSION;

/**
 * What `persistence.ts` stores in IndexedDB: `MemoryLedgerStore.snapshot()`'s
 * own shape (`formatVersion`, `maps`) plus the persistence layer's own
 * bookkeeping (D1, plan §2.5).
 */
export interface StoredSnapshot {
  formatVersion: number;
  /** Bumped by one on every write (`transport.ts`); lets a tab tell its own view from another tab's (`locks.ts`). */
  stateVersion: number;
  savedAt: Date;
  maps: LocalSnapshotMaps;
}

export interface Migration {
  from: number;
  to: number;
  migrate: (snapshot: StoredSnapshot) => StoredSnapshot;
}

/**
 * MUT-300 (ADR-099), 1 → 2: profiles gain the firm switch and memberships a
 * role. A device has no operator, so firm features are off and nothing is
 * requested; its one person owns every profile (ADR-097 §2.2), so every
 * membership is OWNER, the column's own default. New maps, never edits in
 * place: a migration doesn't touch the snapshot it was given.
 */
function addFirmFields(snapshot: StoredSnapshot): StoredSnapshot {
  type Stored<T> = Omit<T, 'firmEnabledAt' | 'firmRequestedAt' | 'firmRequestedByUserId' | 'role'>;
  const orgs = snapshot.maps.orgs as Map<string, Stored<Organization>>;
  const members = snapshot.maps.members as Map<string, Stored<MembershipRecord>>;
  return {
    ...snapshot,
    maps: {
      ...snapshot.maps,
      orgs: new Map([...orgs].map(([id, org]) => [id, { ...org, firmEnabledAt: null, firmRequestedAt: null, firmRequestedByUserId: null }])),
      members: new Map([...members].map(([key, membership]) => [key, { ...membership, role: 'OWNER' as const }])),
    },
  };
}

/**
 * MUT-255, 2 → 3: receipts gain their place in the receipts library. Every
 * receipt saved before this had an expense, so it is FILED, never approved
 * through the library, at version 1; its upload day is its `createdAt` in its
 * profile's timezone, the same backfill the server's migration does.
 */
function addReceiptLibraryFields(snapshot: StoredSnapshot): StoredSnapshot {
  // `server/src/dates.ts` `todayIn` does the same; it isn't on the local backend's import allowlist (ADR-097 §9).
  const dayIn = (timeZone: string, at: Date) => {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
  };
  type Stored = Omit<ExpenseReceiptRecord, 'filingStatus' | 'receivedOn' | 'suggested' | 'approved' | 'approvedAt' | 'approvedByUserId' | 'version'>;
  const receipts = snapshot.maps.expReceipts as Map<string, Stored>;
  const orgs = snapshot.maps.orgs as Map<string, Organization>;
  return {
    ...snapshot,
    maps: {
      ...snapshot.maps,
      expReceipts: new Map(
        [...receipts].map(([id, r]) => [
          id,
          {
            ...r,
            filingStatus: 'FILED' as const,
            receivedOn: dayIn(orgs.get(r.organizationId)?.timezone ?? 'UTC', r.createdAt),
            suggested: null,
            approved: null,
            approvedAt: null,
            approvedByUserId: null,
            version: 1,
          },
        ]),
      ),
    },
  };
}

/**
 * MUT-366, 3 → 4: people gain `emailVerifiedAt`. A device's person never proved an address by mail (local mode has
 * no mail), so it is null.
 */
function addEmailVerifiedAt(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'emailVerifiedAt'>>;
  return {
    ...snapshot,
    maps: { ...snapshot.maps, people: new Map([...people].map(([id, person]) => [id, { ...person, emailVerifiedAt: null }])) },
  };
}

/**
 * MUT-418, 4 → 5: people gain `trialPrompt`. A device has no trial, so nothing was ever answered: null.
 */
function addTrialPrompt(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'trialPrompt'>>;
  return {
    ...snapshot,
    maps: { ...snapshot.maps, people: new Map([...people].map(([id, person]) => [id, { ...person, trialPrompt: null }])) },
  };
}

/**
 * MUT-254, 5 → 6: expenses gain `vendorId`, and the vendors and their names get maps of their own. Nothing saved
 * before had a vendor, so every expense's is null and both maps start empty; a typed vendor resolves on the next save.
 */
function addVendors(snapshot: StoredSnapshot): StoredSnapshot {
  const exps = snapshot.maps.exps as Map<string, Omit<ExpenseRecord, 'vendorId'>>;
  return {
    ...snapshot,
    maps: {
      ...snapshot.maps,
      exps: new Map([...exps].map(([id, expense]) => [id, { ...expense, vendorId: null }])),
      vendors: new Map(),
      vendorNames: new Map(),
    },
  };
}

/**
 * MUT-333, 6 → 7: people gain `closure`. Closing is the hosted account's; a device's person is never closing: null.
 */
function addClosure(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'closure'>>;
  return {
    ...snapshot,
    maps: { ...snapshot.maps, people: new Map([...people].map(([id, person]) => [id, { ...person, closure: null }])) },
  };
}

/**
 * MUT-459, 7 → 8: people gain `operatorAt`. Operators are hosted accounts marked by the admin token; a device's person
 * is never one: null.
 */
function addOperatorAt(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'operatorAt'>>;
  return {
    ...snapshot,
    maps: { ...snapshot.maps, people: new Map([...people].map(([id, person]) => [id, { ...person, operatorAt: null }])) },
  };
}

/**
 * MUT-478, 8 → 9: receivables gain `number` (CHG-YYYY-NNNN), backfilled in the order the server's migration uses, and
 * the counters resume after each organization-year's last number.
 */
function addReceivableNumbers(snapshot: StoredSnapshot): StoredSnapshot {
  const recs = snapshot.maps.recs as Map<string, Omit<ReceivableRecord, 'number'>>;
  const { numbers, counters } = backfillReceivableNumbers([...recs.values()]);
  return {
    ...snapshot,
    maps: {
      ...snapshot.maps,
      recs: new Map([...recs].map(([id, r]) => [id, { ...r, number: numbers.get(id)! }])),
      counters: new Map([...snapshot.maps.counters, ...counters]),
    },
  };
}

/**
 * MUT-480, 9 → 10: credits gain `reasonCode` and supplements gain `reasonCode`, `appliedGrossMinor` and `creditedMinor`,
 * set only by lowering a fee; every existing row reads as Postgres's defaults do (null, null, 0).
 */
function addReductionFields(snapshot: StoredSnapshot): StoredSnapshot {
  const credits = snapshot.maps.credits as Map<string, Omit<CreditRecord, 'reasonCode'>>;
  const supps = snapshot.maps.supps as Map<string, Omit<SupplementRecord, 'reasonCode' | 'appliedGrossMinor' | 'creditedMinor'>>;
  return {
    ...snapshot,
    maps: {
      ...snapshot.maps,
      credits: new Map([...credits].map(([id, c]) => [id, { ...c, reasonCode: null }])),
      supps: new Map([...supps].map(([id, s]) => [id, { ...s, reasonCode: null, appliedGrossMinor: null, creditedMinor: 0n }])),
    },
  };
}

/** MUT-481, 10 → 11: payments gain `receiptNumber`. A device's payments are a person's own, which never carry one: null. */
function addReceiptNumber(snapshot: StoredSnapshot): StoredSnapshot {
  const pays = snapshot.maps.pays as Map<string, Omit<PaymentRecord, 'receiptNumber'>>;
  return { ...snapshot, maps: { ...snapshot.maps, pays: new Map([...pays].map(([id, p]) => [id, { ...p, receiptNumber: null }])) } };
}

/**
 * MUT-479, 11 → 12: fee proposals gain `agreementType` and `draft`. As the SQL backfill: CONTINGENCY where contingency
 * terms are set, else FIXED; no proposal had a draft.
 */
function addProposalDrafts(snapshot: StoredSnapshot): StoredSnapshot {
  const props = snapshot.maps.props as Map<string, Omit<FeeProposalRecord, 'agreementType' | 'draft'>>;
  return {
    ...snapshot,
    maps: { ...snapshot.maps, props: new Map([...props].map(([id, p]) => [id, { ...p, agreementType: p.commissionRateBasisPoints === null ? 'FIXED' : 'CONTINGENCY', draft: null }])) },
  };
}

/**
 * MUT-443, 12 → 13: payments gain `reversalReasonCode`, which only a Malafat correction sets. Nothing on a device was
 * corrected that way (as the SQL column, every existing payment has none): null.
 */
function addReversalReasonCode(snapshot: StoredSnapshot): StoredSnapshot {
  const pays = snapshot.maps.pays as Map<string, Omit<PaymentRecord, 'reversalReasonCode'>>;
  return { ...snapshot, maps: { ...snapshot.maps, pays: new Map([...pays].map(([id, p]) => [id, { ...p, reversalReasonCode: null }])) } };
}

/**
 * MUT-302, 13 → 14: expenses gain `vatTreatment`, `vatRateBasisPoints`, `netMinor` and `vatMinor` (ADR-231). Nothing
 * on a device recorded VAT (as the SQL columns, every existing expense reads "No VAT recorded"): null, never a split.
 */
function addExpenseVat(snapshot: StoredSnapshot): StoredSnapshot {
  const exps = snapshot.maps.exps as Map<string, Omit<ExpenseRecord, 'vatTreatment' | 'vatRateBasisPoints' | 'netMinor' | 'vatMinor'>>;
  return { ...snapshot, maps: { ...snapshot.maps, exps: new Map([...exps].map(([id, e]) => [id, { ...e, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null }])) } };
}

/**
 * MUT-303, 14 → 15: vendors gain `lastCurrency`, `lastVatTreatment` and `lastVatRateBasisPoints`. A device's vendors
 * learn them from their next expense; nothing is seeded (the server seeds currency only, from Postgres).
 */
function addVendorDefaults(snapshot: StoredSnapshot): StoredSnapshot {
  const vendors = snapshot.maps.vendors as Map<string, Omit<VendorRecord, 'lastCurrency' | 'lastVatTreatment' | 'lastVatRateBasisPoints'>>;
  return { ...snapshot, maps: { ...snapshot.maps, vendors: new Map([...vendors].map(([id, v]) => [id, { ...v, lastCurrency: null, lastVatTreatment: null, lastVatRateBasisPoints: null }])) } };
}

/**
 * MUT-557, 15 → 16: expenses gain `allocationNumber` (ADR-246). Nothing on a device recorded one (as the SQL column,
 * every existing expense reads "none recorded"): null.
 */
function addAllocationNumber(snapshot: StoredSnapshot): StoredSnapshot {
  const exps = snapshot.maps.exps as Map<string, Omit<ExpenseRecord, 'allocationNumber'>>;
  return { ...snapshot, maps: { ...snapshot.maps, exps: new Map([...exps].map(([id, e]) => [id, { ...e, allocationNumber: null }])) } };
}

/**
 * MUT-593, 16 → 17: a Malafat integration gains the operator's per-firm delegation switch (ADR-254). A device has no
 * operator and no Malafat: off.
 */
function addDelegationSwitch(snapshot: StoredSnapshot): StoredSnapshot {
  const ints = snapshot.maps.ints as Map<string, Omit<IntegrationRecord, 'delegationEnabledAt' | 'delegationEnabledBy'>>;
  return { ...snapshot, maps: { ...snapshot.maps, ints: new Map([...ints].map(([id, i]) => [id, { ...i, delegationEnabledAt: null, delegationEnabledBy: null }])) } };
}

/**
 * MUT-594, 17 → 18: a profile gains `memberSyncAt`, set when Malafat starts syncing its members (ADR-254 D2). A
 * device has no Malafat: null.
 */
function addMemberSyncAt(snapshot: StoredSnapshot): StoredSnapshot {
  const orgs = snapshot.maps.orgs as Map<string, Omit<Organization, 'memberSyncAt'>>;
  return { ...snapshot, maps: { ...snapshot.maps, orgs: new Map([...orgs].map(([id, o]) => [id, { ...o, memberSyncAt: null }])) } };
}

/**
 * MUT-596, 18 → 19: a person gains `passwordChosen`, false only for an account Sign in with Malafat created. A device
 * has no Malafat: true.
 */
function addPasswordChosen(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'passwordChosen'>>;
  return { ...snapshot, maps: { ...snapshot.maps, people: new Map([...people].map(([id, p]) => [id, { ...p, passwordChosen: true }])) } };
}

/** MUT-535, 19 → 20: a person gains `monthlySummaryMail`. The mail is the hosted account's; a device keeps the default: null. */
function addMonthlySummaryMail(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'monthlySummaryMail'>>;
  return { ...snapshot, maps: { ...snapshot.maps, people: new Map([...people].map(([id, p]) => [id, { ...p, monthlySummaryMail: null }])) } };
}

/** ADR-279, 22 → 23: a person gains `offerMail`. Promotional mail is the hosted account's; a device keeps the default: null. */
function addOfferMail(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'offerMail'>>;
  return { ...snapshot, maps: { ...snapshot.maps, people: new Map([...people].map(([id, p]) => [id, { ...p, offerMail: null }])) } };
}

/** MUT-675, 23 → 24: a person gains `getStartedDismissedAt`. The Get started card is the hosted account's; a device keeps the default: null. */
function addGetStartedDismissedAt(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'getStartedDismissedAt'>>;
  return { ...snapshot, maps: { ...snapshot.maps, people: new Map([...people].map(([id, p]) => [id, { ...p, getStartedDismissedAt: null }])) } };
}

/**
 * MUT-788, 24 → 25: an organization gains its address (four columns) and a person gains the roles `businessAt` (chose
 * "For a business" at signup) and `accountantAt` (approved Accountant). Both belong to the hosted account; a device
 * keeps the defaults: null.
 */
function addAddressAndRoles(snapshot: StoredSnapshot): StoredSnapshot {
  const orgs = snapshot.maps.orgs as Map<string, Omit<Organization, 'addressLine1' | 'city' | 'postalCode' | 'addressCountry'>>;
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'businessAt' | 'accountantAt'>>;
  return {
    ...snapshot,
    maps: {
      ...snapshot.maps,
      orgs: new Map([...orgs].map(([id, o]) => [id, { ...o, addressLine1: null, city: null, postalCode: null, addressCountry: null }])),
      people: new Map([...people].map(([id, p]) => [id, { ...p, businessAt: null, accountantAt: null }])),
    },
  };
}

/**
 * MUT-787 (ADR-363), 25 → 26: a person gains `privateChosenAt`, the time they chose "For my own expenses". The hosted
 * account's (the records file writes null); a device keeps none: null, so a snapshot from 25 never reads `undefined`.
 */
function addPrivateChosenAt(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'privateChosenAt'>>;
  return { ...snapshot, maps: { ...snapshot.maps, people: new Map([...people].map(([id, p]) => [id, { ...p, privateChosenAt: null }])) } };
}

/**
 * MUT-762 (accountant desk v2), 26 → 27: a person gains `phone`, their own number as typed. A device's person has none
 * until they enter one under You; a snapshot from 26 never reads `undefined`.
 */
function addPhone(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'phone'>>;
  return { ...snapshot, maps: { ...snapshot.maps, people: new Map([...people].map(([id, p]) => [id, { ...p, phone: null }])) } };
}

/**
 * MUT-1044 (ADR-378), 27 → 28: a person gains `signedUpVia`, how a self-made account came to be. A device's person has none: null,
 * so a snapshot from 27 never reads `undefined`.
 */
function addSignedUpVia(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'signedUpVia'>>;
  return { ...snapshot, maps: { ...snapshot.maps, people: new Map([...people].map(([id, p]) => [id, { ...p, signedUpVia: null }])) } };
}

/**
 * MUT-1059, 28 → 29: an expense gains `occurredTime`, the time its receipt printed beside the date. Nothing on a device read one: null,
 * so a snapshot from 28 never reads `undefined`.
 */
function addOccurredTime(snapshot: StoredSnapshot): StoredSnapshot {
  const exps = snapshot.maps.exps as Map<string, Omit<ExpenseRecord, 'occurredTime'>>;
  return { ...snapshot, maps: { ...snapshot.maps, exps: new Map([...exps].map(([id, e]) => [id, { ...e, occurredTime: null }])) } };
}

/**
 * MUT-1456 (ADR-475), 29 → 30: a project gains informational dates and notes, none on a device yet: null. (The groups
 * become projects once projects are on: `groupsBecomeProjects`.)
 */
export function addProjectFields(snapshot: StoredSnapshot): StoredSnapshot {
  const projs = snapshot.maps.projs as Map<string, Omit<ProjectRecord, 'startOn' | 'endOn' | 'notes'>>;
  return { ...snapshot, maps: { ...snapshot.maps, projs: new Map([...projs].map(([id, p]) => [id, { ...p, startOn: null, endOn: null, notes: null }])) } };
}

/**
 * MUT-1472 (ADR-482), 30 → 31: a profile's cards and bank accounts, none on a device yet: an empty `paymentAccounts`
 * map. Expenses and payments name one with an optional `paymentAccountId`, absent on older records (reads none).
 */
export function addPaymentAccounts(snapshot: StoredSnapshot): StoredSnapshot {
  return { ...snapshot, maps: { ...snapshot.maps, paymentAccounts: new Map() } };
}

/**
 * MUT-1606 (ADR-488), 31 → 32: a bank account may carry transfer details and be the one printed on invoices; none is
 * yet on a device: every field null, nothing printed.
 */
export function addTransferDetails(snapshot: StoredSnapshot): StoredSnapshot {
  const accounts = snapshot.maps.paymentAccounts as Map<string, Omit<PaymentAccountRecord, keyof PaymentAccountTransferFields | 'onDocuments'>>;
  return { ...snapshot, maps: { ...snapshot.maps, paymentAccounts: new Map([...accounts].map(([id, a]) => [id, { ...a, bankName: null, branchCode: null, accountNumber: null, holderName: null, iban: null, onDocuments: false }])) } };
}

/**
}

/**
 * MUT-1621, 32 → 33: a customer gains a kind and a contact name; a device's customers are people with none.
 */
function addCustomerKind(snapshot: StoredSnapshot): StoredSnapshot {
  const custs = snapshot.maps.custs as Map<string, Omit<CustomerRecord, 'kind' | 'contactName'>>;
  return { ...snapshot, maps: { ...snapshot.maps, custs: new Map([...custs].map(([id, c]) => [id, { ...c, kind: 'PERSON', contactName: null }])) } };
}

/**
 * MUT-1443 (ADR-493), 33 → 34: cheques, none on a device yet: an empty `cheques` map. An Owed may name the cheque it
 * was raised for with an optional `bouncedChequeId`, absent on older records (reads none).
 */
export function addCheques(snapshot: StoredSnapshot): StoredSnapshot {
  return { ...snapshot, maps: { ...snapshot.maps, cheques: new Map() } };
}

/**
 * MUT-1639 (ADR-501), 34 → 35: a card may name its issuer; none does yet on a device: null on every account.
 */
export function addPaymentAccountIssuer(snapshot: StoredSnapshot): StoredSnapshot {
  const accounts = snapshot.maps.paymentAccounts as Map<string, PaymentAccountRecord>;
  return { ...snapshot, maps: { ...snapshot.maps, paymentAccounts: new Map([...accounts].map(([id, a]) => [id, { ...a, issuer: null }])) } };
}

/** MUT-1654, 35 → 36: a person gains `booksCheckWindow` (the Books check period they chose); null is the default, Last 3 months. */
export function addBooksCheckWindow(snapshot: StoredSnapshot): StoredSnapshot {
  const people = snapshot.maps.people as Map<string, Omit<UserRecord, 'booksCheckWindow'>>;
  return { ...snapshot, maps: { ...snapshot.maps, people: new Map([...people].map(([id, p]) => [id, { ...p, booksCheckWindow: null }])) } };
}

/** MUT-726, 37 → 38: a Malafat integration gains `returnHosts` (where a Tax Authority connect from Malafat may return); a device has no Malafat: none. */
export function addReturnHosts(snapshot: StoredSnapshot): StoredSnapshot {
  const ints = snapshot.maps.ints as Map<string, Omit<IntegrationRecord, 'returnHosts'>>;
  return { ...snapshot, maps: { ...snapshot.maps, ints: new Map([...ints].map(([id, i]) => [id, { ...i, returnHosts: [] }])) } };
}

/**
 * MUT-960 (ADR-512), 36 → 37: the firm flag and its request are retired, so profiles drop `firmEnabledAt`,
 * `firmRequestedAt` and `firmRequestedByUserId` (a device never set them: an operator turned firm features on).
 */
export function dropFirmFields(snapshot: StoredSnapshot): StoredSnapshot {
  const RETIRED = ['firmEnabledAt', 'firmRequestedAt', 'firmRequestedByUserId'];
  const orgs = snapshot.maps.orgs as Map<string, Organization>;
  const strip = (org: Organization): Organization => Object.fromEntries(Object.entries(org).filter(([field]) => !RETIRED.includes(field))) as unknown as Organization;
  return { ...snapshot, maps: { ...snapshot.maps, orgs: new Map([...orgs].map(([id, o]) => [id, strip(o)])) } };
}

/**
 * MUT-1727 (ADR-512), 38 → 39: an agreement gains `intervalMonths` and `officeClientId`. A device holds no office fee:
 * every agreement is charged monthly (1) and bills no client book (null).
 */
export function addAgreementInterval(snapshot: StoredSnapshot): StoredSnapshot {
  const agrs = snapshot.maps.agrs as Map<string, Omit<AgreementRecord, 'intervalMonths' | 'officeClientId'>>;
  return { ...snapshot, maps: { ...snapshot.maps, agrs: new Map([...agrs].map(([id, a]) => [id, { ...a, intervalMonths: 1, officeClientId: null }])) } };
}

/** MUT-1825, 39 → 40: a cheque gains `bankName` (a bank outside the Israeli list, typed); null on every cheque a device holds. */
export function addChequeBankName(snapshot: StoredSnapshot): StoredSnapshot {
  const cheques = (snapshot.maps.cheques ?? new Map()) as Map<string, Omit<ChequeRecord, 'bankName'>>;
  return { ...snapshot, maps: { ...snapshot.maps, cheques: new Map([...cheques].map(([id, c]) => [id, { ...c, bankName: null }])) } };
}

/** MUT-1866, 40 → 41: a customer gains a country (ISO 3166-1 alpha-2); null on every customer a device holds (the issuer's country). */
export function addCustomerCountry(snapshot: StoredSnapshot): StoredSnapshot {
  const custs = snapshot.maps.custs as Map<string, Omit<CustomerRecord, 'country'>>;
  return { ...snapshot, maps: { ...snapshot.maps, custs: new Map([...custs].map(([id, c]) => [id, { ...c, country: null }])) } };
}

/** MUT-2088 (ADR-640), 41 → 42: a payment account gains `statementDay`, the day the person chose; null on every account a device holds (learning). */
export function addStatementDay(snapshot: StoredSnapshot): StoredSnapshot {
  const accounts = snapshot.maps.paymentAccounts as Map<string, PaymentAccountRecord>;
  return { ...snapshot, maps: { ...snapshot.maps, paymentAccounts: new Map([...accounts].map(([id, a]) => [id, { ...a, statementDay: null }])) } };
}

/** MUT-2136 (ADR-648), 42 → 43: a category gains `groupKey`; null on every category a device holds (resolved from its preset entry). */
export function addCategoryGroupFields(snapshot: StoredSnapshot): StoredSnapshot {
  const expCats = snapshot.maps.expCats as Map<string, Omit<ExpenseCategoryRecord, 'groupKey'>>;
  return { ...snapshot, maps: { ...snapshot.maps, expCats: new Map([...expCats].map(([id, c]) => [id, { ...c, groupKey: null }])) } };
}

/** MUT-1899 (ADR-662 d7), 43 → 44: a profile gains the operator's "MTB3A owns the money" stamp; never set on a device: null. */
export function addMoneyOwner(snapshot: StoredSnapshot): StoredSnapshot {
  const orgs = snapshot.maps.orgs as Map<string, Omit<Organization, 'moneyOwnerMtb3aAt'>>;
  return { ...snapshot, maps: { ...snapshot.maps, orgs: new Map([...orgs].map(([id, o]) => [id, { ...o, moneyOwnerMtb3aAt: null }])) } };
}

/** MUT-2057 (ADR-670), 44 → 45: a cheque gains its return (day, reason code and note, bank fee and the expense it was saved as); null on every cheque a device holds. */
export function addChequeReturn(snapshot: StoredSnapshot): StoredSnapshot {
  const cheques = (snapshot.maps.cheques ?? new Map()) as Map<string, Omit<ChequeRecord, 'returnedOn' | 'returnReasonCode' | 'returnReasonNote' | 'bankFeeMinor' | 'bankFeeCurrency' | 'feeExpenseId'>>;
  const none = { returnedOn: null, returnReasonCode: null, returnReasonNote: null, bankFeeMinor: null, bankFeeCurrency: null, feeExpenseId: null };
  return { ...snapshot, maps: { ...snapshot.maps, cheques: new Map([...cheques].map(([id, c]) => [id, { ...c, ...none }])) } };
}

/** MUT-642, 20 → 21: a customer gains a VAT/company number and an address, both unknown on a device: null. */
function addCustomerTaxId(snapshot: StoredSnapshot): StoredSnapshot {
  const custs = snapshot.maps.custs as Map<string, Omit<CustomerRecord, 'taxId' | 'address'>>;
  return { ...snapshot, maps: { ...snapshot.maps, custs: new Map([...custs].map(([id, c]) => [id, { ...c, taxId: null, address: null }])) } };
}

/**
 * MUT-660, 21 → 22: a customer gains a documents preference (null: the profile default), and every Owed and Received a
 * "not for invoice" mark (false). Invoicing is off on a device, so they are kept and round-trip but change nothing here.
 * MUT-709 (same unreleased version): a Received also carries its client request key, null when none was sent.
 * MUT-643 (same unreleased version): an empty `refunds` map; a device never writes a refund (no issuing signed out).
 */
function addDocumentsFields(snapshot: StoredSnapshot): StoredSnapshot {
  const custs = snapshot.maps.custs as Map<string, Omit<CustomerRecord, 'documentsPreference'>>;
  const recs = snapshot.maps.recs as Map<string, Omit<ReceivableRecord, 'notForInvoice'>>;
  const pays = snapshot.maps.pays as Map<string, Omit<PaymentRecord, 'notForInvoice' | 'clientRequestKey'> & { clientRequestKey?: string | null }>;
  return {
    ...snapshot,
    maps: {
      ...snapshot.maps,
      custs: new Map([...custs].map(([id, c]) => [id, { ...c, documentsPreference: null }])),
      recs: new Map([...recs].map(([id, r]) => [id, { ...r, notForInvoice: false }])),
      pays: new Map([...pays].map(([id, p]) => [id, { ...p, notForInvoice: false, clientRequestKey: p.clientRequestKey ?? null }])),
      refunds: new Map(),
    },
  };
}

/** MUT-1456 (ADR-475), 45 → 46: which project each expense group became, none on a device yet: an empty `groupProjects` map. */
function addGroupProjects(snapshot: StoredSnapshot): StoredSnapshot {
  return { ...snapshot, maps: { ...snapshot.maps, groupProjects: new Map<string, GroupProjectRecord>() } };
}

/** MUT-1515 (ADR-743), 46 → 47: budgets, none on a device yet. */
function addBudgets(snapshot: StoredSnapshot): StoredSnapshot {
  return { ...snapshot, maps: { ...snapshot.maps, budgets: new Map(), budgetLines: new Map(), budgetLineChanges: new Map(), budgetSettings: new Map() } };
}

/**
 * MUT-1456 (ADR-475): once projects are on, every live expense group on the device becomes a project with no customer and
 * its members join it, by the rules of the server's step (`server/src/projects/groups-to-projects.ts`). Not a format
 * step: a device upgrades its format while projects are still off, and people keep editing groups until the switch. So
 * it runs on every load, and does nothing once each group is in `groupProjects`. The project takes the group's id, so
 * a page that reloads (or a second tab) before anything is saved works out the same projects. The group maps stay,
 * unread, like the server's tables (MUT-1460 drops them). Stamped with the snapshot's `savedAt`: loading has no clock.
 */
export function groupsBecomeProjects(snapshot: StoredSnapshot): StoredSnapshot {
  const { maps, savedAt } = snapshot;
  const result = groupsToProjects(
    { groups: maps.expGroups.values(), marks: maps.groupMarks.values(), expenses: maps.exps.values(), projects: maps.projs.values(), mapped: maps.groupProjects.values() },
    savedAt,
    (group) => group.id,
  );
  if (result.projects.length === 0) return snapshot;
  const exps = new Map(maps.exps);
  for (const [expenseId, projectId] of result.joins) {
    const e = exps.get(expenseId)!;
    exps.set(expenseId, { ...e, projectId, version: e.version + 1, updatedAt: savedAt });
  }
  return {
    ...snapshot,
    maps: {
      ...maps,
      exps,
      projs: new Map([...maps.projs, ...result.projects.map((p) => [p.id, p] as const)]),
      groupProjects: new Map([...maps.groupProjects, ...result.mapRows.map((m) => [m.groupId, m] as const)]),
    },
  };
}

/**
 * Ordered `(from → to)` migrations run in sequence when a loaded snapshot's
 * `formatVersion` is older than `LOCAL_FORMAT_VERSION` (D1, brief §2.5). A
 * shape change adds a function here; the fingerprint test catches a
 * forgotten one (`__tests__/format-fingerprint.test.ts`).
 */
export const MIGRATIONS: readonly Migration[] = [
  { from: 1, to: 2, migrate: addFirmFields },
  { from: 2, to: 3, migrate: addReceiptLibraryFields },
  { from: 3, to: 4, migrate: addEmailVerifiedAt },
  { from: 4, to: 5, migrate: addTrialPrompt },
  { from: 5, to: 6, migrate: addVendors },
  { from: 6, to: 7, migrate: addClosure },
  { from: 7, to: 8, migrate: addOperatorAt },
  { from: 8, to: 9, migrate: addReceivableNumbers },
  { from: 9, to: 10, migrate: addReductionFields },
  { from: 10, to: 11, migrate: addReceiptNumber },
  { from: 11, to: 12, migrate: addProposalDrafts },
  { from: 12, to: 13, migrate: addReversalReasonCode },
  { from: 13, to: 14, migrate: addExpenseVat },
  { from: 14, to: 15, migrate: addVendorDefaults },
  { from: 15, to: 16, migrate: addAllocationNumber },
  { from: 16, to: 17, migrate: addDelegationSwitch },
  { from: 17, to: 18, migrate: addMemberSyncAt },
  { from: 18, to: 19, migrate: addPasswordChosen },
  { from: 19, to: 20, migrate: addMonthlySummaryMail },
  { from: 20, to: 21, migrate: addCustomerTaxId },
  { from: 21, to: 22, migrate: addDocumentsFields },
  { from: 22, to: 23, migrate: addOfferMail },
  { from: 23, to: 24, migrate: addGetStartedDismissedAt },
  { from: 24, to: 25, migrate: addAddressAndRoles },
  { from: 25, to: 26, migrate: addPrivateChosenAt },
  { from: 26, to: 27, migrate: addPhone },
  { from: 27, to: 28, migrate: addSignedUpVia },
  { from: 28, to: 29, migrate: addOccurredTime },
  { from: 29, to: 30, migrate: addProjectFields },
  { from: 30, to: 31, migrate: addPaymentAccounts },
  { from: 31, to: 32, migrate: addTransferDetails },
  { from: 32, to: 33, migrate: addCustomerKind },
  { from: 33, to: 34, migrate: addCheques },
  { from: 34, to: 35, migrate: addPaymentAccountIssuer },
  { from: 35, to: 36, migrate: addBooksCheckWindow },
  { from: 36, to: 37, migrate: dropFirmFields },
  { from: 37, to: 38, migrate: addReturnHosts },
  { from: 38, to: 39, migrate: addAgreementInterval },
  { from: 39, to: 40, migrate: addChequeBankName },
  { from: 40, to: 41, migrate: addCustomerCountry },
  { from: 41, to: 42, migrate: addStatementDay },
  { from: 42, to: 43, migrate: addCategoryGroupFields },
  { from: 43, to: 44, migrate: addMoneyOwner },
  { from: 44, to: 45, migrate: addChequeReturn },
  { from: 45, to: 46, migrate: addGroupProjects },
  { from: 46, to: 47, migrate: addBudgets },
];

/**
 * Applies every migration in order starting from `snapshot.formatVersion`
 * until it reaches `LOCAL_FORMAT_VERSION`. A missing step in the chain is a
 * bug (a shape changed without a matching migration), not a recoverable
 * runtime state, so it throws rather than silently stopping short. With projects on, the groups then become projects (MUT-1456).
 */
export function migrate(snapshot: StoredSnapshot, projectsV2: boolean = projectsSignedOut()): StoredSnapshot {
  let current = snapshot;
  while (current.formatVersion < LOCAL_FORMAT_VERSION) {
    const step = MIGRATIONS.find((m) => m.from === current.formatVersion);
    if (!step) {
      throw new Error(`No local-mode migration from format version ${current.formatVersion} to ${LOCAL_FORMAT_VERSION}`);
    }
    current = { ...step.migrate(current), formatVersion: step.to };
  }
  return projectsV2 ? groupsBecomeProjects(current) : current;
}
