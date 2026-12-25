import type { NumberingCategory, NumberingRanges, NumberRange } from './numbering.js';

/** MUT-1407 (epic MUT-1400, ADR-474): what one accountant keeps about one client book: its number, private notes, and when they last opened its identity. */
export interface ClientRecord {
  accountantUserId: string;
  /** MUT-1547 (ADR-512): the office this record belongs to (the second key); null until the accountant has an office. */
  officeOrganizationId: string | null;
  organizationId: string;
  clientNumber: number | null;
  /** The accountant's own notes; never logged, never in an audit row, never shown to the profile's owners. */
  notes: string | null;
  /** MUT-1410 writes it: when the accountant last opened this client's identity (the client's later changes are marked for them). */
  identitySeenAt: Date | null;
  /** MUT-1549 (ADR-512 d4): the office member who manages the client; null = the office's owners. Office desks only. */
  managerUserId: string | null;
  /** MUT-1726 (design §17.1): the customer on the office's books this client is billed as; null when none. */
  customerId: string | null;
  /** MUT-1726: when the link was first decided; set = never linked by itself again (an unlink stays unlinked). */
  customerLinkedAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** One write: absent keeps the field, null clears it. */
export interface ClientRecordWrite {
  clientNumber?: number | null;
  notes?: string | null;
}

export type ClientRecordPutResult =
  | { kind: 'created' | 'updated'; record: ClientRecord }
  | { kind: 'stale'; record: ClientRecord }
  | { kind: 'not_found' }
  /** The number is held by another of the accountant's clients (`heldBy`: that profile's id). */
  | { kind: 'taken'; heldBy: string };

export type CustomerLinkResult = { kind: 'set'; record: ClientRecord } | { kind: 'taken'; heldBy: string };

/**
 * MUT-1547 (ADR-512): whose desk a record or a range belongs to. With `byOffice` (ACCOUNTANT_OFFICE on and the office
 * known) rows are read and matched by the office; otherwise by the accountant, as before. A known office is written on
 * every row either way, and the accountant on every new row, so both keys stay whole until the old one is dropped.
 */
export interface DeskKey {
  accountantUserId: string;
  officeId: string | null;
  byOffice: boolean;
}

/** The desk key of one accountant: by the office when `on` and they have one, else by the accountant. */
export function deskKey(accountantUserId: string, officeId: string | null, on: boolean): DeskKey {
  return { accountantUserId, officeId, byOffice: on && officeId !== null };
}

/**
 * MUT-1407 (ADR-474). Session only. The routes check that the person may read the profile (an ACTIVE grant) before any
 * call; the store holds the uniqueness of a number per desk (partial unique indexes, one definition in memory).
 */
export interface ClientRecordRepository {
  get(key: DeskKey, organizationId: string): Promise<ClientRecord | null>;
  /** Every record of the desk (one read for the whole desk list and for the numbers in use). */
  listFor(key: DeskKey): Promise<ClientRecord[]>;
  /** `expectedVersion` null creates the row (stale when one exists); otherwise the write applies only at that version. */
  put(key: DeskKey, organizationId: string, write: ClientRecordWrite, expectedVersion: number | null, at: Date): Promise<ClientRecordPutResult>;
  /** The accountant opened the client's identity: stamps `identitySeenAt` (the row is created when absent). The version stays. */
  markIdentitySeen(key: DeskKey, organizationId: string, at: Date): Promise<ClientRecord>;
  /** The desk's own ranges, by category; a category with none uses the pack default. */
  rangesOf(key: DeskKey): Promise<Map<NumberingCategory, NumberRange>>;
  /** Replaces the desk's ranges with this full set (the caller has validated it). */
  setRanges(key: DeskKey, ranges: NumberingRanges, at: Date): Promise<void>;
  /** MUT-1549: sets or clears the client's manager on an office desk (the row is created when absent). The version stays. */
  setManager(key: DeskKey, organizationId: string, managerUserId: string | null, at: Date): Promise<ClientRecord>;
  /** MUT-1549: the clients (profile ids) this member manages in the office. */
  managedBy(officeId: string, userId: string): Promise<string[]>;
  /** MUT-1549: every client one member manages moves to another (null: back to the owners), in one write; how many moved. */
  reassignManager(officeId: string, fromUserId: string, toUserId: string | null, at: Date): Promise<number>;
  /** MUT-1549 (design §15.2): a member leaves the office: their clients go back to the owners and their scope goes. */
  dropMember(officeId: string, userId: string): Promise<void>;
  /**
   * MUT-1726: links the client to a customer on the office's books (null unlinks; the customer stays) and stamps
   * `customerLinkedAt` when it has none. The row is created when absent; the version stays. A customer already linked
   * to another of the office's clients is `taken` (unique per office).
   */
  setCustomerLink(key: DeskKey, organizationId: string, customerId: string | null, at: Date): Promise<CustomerLinkResult>;
  /** MUT-1726: of these customers on the office's books, the client book (profile id) each is linked to. */
  clientsOfCustomers(officeId: string, customerIds: readonly string[]): Promise<Map<string, string>>;
  /** MUT-1549: whether an office owner let this staff member open every client. */
  allClientsOf(officeId: string, userId: string): Promise<boolean>;
  setAllClients(officeId: string, userId: string, allClients: boolean, at: Date): Promise<void>;
  /** MUT-2574: whether an office owner lets this staff member open clients' payroll. A change of role turns it off. */
  payrollAllowed(officeId: string, userId: string): Promise<boolean>;
  setPayrollAllowed(officeId: string, userId: string, payroll: boolean, at: Date): Promise<void>;
  /** MUT-2574: everyone in the office it is on for, as user ids. */
  payrollAllowedIn(officeId: string): Promise<string[]>;
}
