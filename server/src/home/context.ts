import type { IsoDate } from '../dates.js';
import type { OpenRequestsReader } from '../document-requests/client-side.js';
import { toIssueListOf } from '../issuing/issuer-pack.js';
import { repeatDueOf } from '../routes/repeat-schedules.js';
import type { DueItem } from '../issuing/documents-due.js';
import type { LedgerStore, MembershipRole, Organization } from '../repositories/ports.js';
import { NO_VAT_VIEW, periodBlockOf, type PeriodBlock } from '../reminders/period-view.js';
import type { VatPeriodKind } from '../vat-periods/types.js';
import type { CollectionSequenceRecord } from '../collections/records.js';
import { OPEN_COLLECTIONS_READ } from '../collections/due.js';
import type { HomeDismissal } from './dismissals.js';

/**
 * MUT-2043 (ADR-630): what every Home source reads about the caller and the profile, decided once by the route, and
 * the reads two sources share (each made at most once per request, on first use).
 */
export interface HomeFlags {
  /** CHEQUES (ADR-493): cheques to clear. */
  cheques: boolean;
  /** BOOKS_CHECK: the Books check card. */
  booksCheck: boolean;
  /** TAX_DETAILS_REQUIRED or ONE_BUSINESS_IDENTITY, with CLIENT_IDENTITY: the tax identity gates issuing (ADR-541, ADR-554). */
  taxIdentity: boolean;
  /** ACCOUNTANT_REQUESTS (ADR-626): pending connection requests count in the Accountant section. */
  accountantRequests: boolean;
  /** MUT-2088 (ADR-640): statements are on here (app.ts `statementsOn`): the Home read carries the statement schedule. */
  statements: boolean;
  /** MUT-2008 (REPEAT_DOCUMENTS, ADR-657): repeat schedules' dates count in To issue. */
  repeatDocuments?: boolean;
  /** MUT-2322 (COLLECTIONS with customer reminders): collection steps due, and overdue_owed leaves customers being chased. */
  collections?: boolean;
}

export interface HomeContext {
  store: LedgerStore;
  organization: Organization;
  userId: string;
  userEmail: string;
  role: MembershipRole;
  /** Owner or co-owner (`ownsProfile`): the VAT period, the accountant's asks and the Accountant section are theirs. */
  owner: boolean;
  /** May issue on this profile and invoicing is on for it (`canIssueOn` + `invoicingOn`). */
  canIssue: boolean;
  today: IsoDate;
  now: Date;
  flags: HomeFlags;
  shared: HomeShared;
  /** MUT-2687: the profile's open document requests; null while CLIENT_ANSWERS is off. */
  clientRequests?: OpenRequestsReader | null;
}

export interface HomeShared {
  /** To issue (or To attach, while it issues elsewhere); empty where the caller can't issue. */
  toIssue(): Promise<{ items: DueItem[]; action: 'ISSUE' | 'ATTACH' }>;
  /** MUT-2008: the repeat schedules' dates due (empty where the caller can't issue or the flag is off). */
  repeatDue(): Promise<Array<{ customerId: string; date: IsoDate; scheduleId: string }>>;
  /** The profile's reporting periods (period-view.ts), with the profile's receipts to review in `toFile`. */
  periods(): Promise<{ kind: VatPeriodKind; block: PeriodBlock | null }>;
  /** MUT-2322: the profile's open collection sequences (empty while COLLECTIONS is off). */
  openCollections(): Promise<CollectionSequenceRecord[]>;
  /** MUT-2341: what the person dismissed on this profile. */
  dismissals(): Promise<HomeDismissal[]>;
}

function once<T>(read: () => Promise<T>): () => Promise<T> {
  let value: Promise<T> | null = null;
  return () => (value ??= read());
}

export function homeShared(input: Pick<HomeContext, 'store' | 'organization' | 'userId' | 'canIssue' | 'today'> & { repeat?: { now: Date } | null; collections?: boolean }): HomeShared {
  const { store, organization, today } = input;
  return {
    dismissals: once(() => store.homeDismissals.listOf(organization.id, input.userId)),
    openCollections: once(async () => (input.collections ? (await store.collectionSequences.list(organization.id, { states: ['ACTIVE', 'PAUSED'] }, { limit: OPEN_COLLECTIONS_READ, cursor: null })).items : [])),
    repeatDue: once(async () => (input.canIssue && input.repeat ? (await repeatDueOf(store, organization, input.repeat.now)).map((r) => ({ customerId: r.schedule.customerId, date: r.date, scheduleId: r.schedule.id })) : [])),
    toIssue: once(async () => (input.canIssue ? toIssueListOf(store, organization) : { items: [], action: 'ISSUE' as const })),
    periods: once(async () => {
      const [views, receipts] = await Promise.all([store.vatPeriods.viewsOf([organization.id]), store.expenseReceipts.countByFilingStatus(organization.id, { unknown: false })]);
      return periodBlockOf(store, organization.id, views.get(organization.id) ?? NO_VAT_VIEW, today, receipts.toReview);
    }),
  };
}
