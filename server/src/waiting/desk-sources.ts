import { missingReceiptsOf } from '../reminders/missing.js';
import { addDays, todayIn } from '../dates.js';
import { DUE_SOON_DAYS } from '../home/rules.js';
import { OPEN_ALLOCATION_HOLD_STATUSES, type LedgerStore, type VatClientView, type VatPeriodRecord } from '../repositories/ports.js';
import { customerView } from '../routes/accountant-customers.js';
import { ACCOUNTANT_REVIEWS_FORM_101 } from '../payroll/form101/review.js';
import { vatPackFor } from '../vat-periods/pack.js';
import { officeReasonOf, type OfficeRequestsReader } from '../document-requests/office-side.js';
import type { HoursDesk } from '../payroll/hours/desk.js';
import type { ConversationKind } from '../support/records.js';
import { form101Items } from './form-101.js';
import { found, item, WAITING_ITEMS, WAITING_READ, type WaitingItem, type WaitingSource } from './types.js';

/** A client book the desk lists as active and readable. */
export interface DeskClient {
  profileId: string;
  name: string;
  business: boolean;
  timezone: string;
}

export interface DeskWaitingContext {
  store: LedgerStore;
  userId: string;
  now: Date;
  /** Every client this person may open now (the route's `clientBooksOf`); no source reads another profile. */
  clients: readonly DeskClient[];
  /** The books their conversations list (`readableBooksOf`), so Messages counts the same. */
  conversationBooks: readonly string[];
  /** MUT-2574: of `clients`, the ones whose payroll they open (payroll/access.ts). */
  payrollClients: readonly string[];
  vatViews(): Promise<Map<string, VatClientView>>;
  /** MUT-2575 (PAYROLL_HOURS): the filed months that wait for payslips, by the readers' rule; null while it is off. */
  hoursDesk: Pick<HoursDesk, 'waiting'> | null;
  /** MUT-2694: what the office asked these clients for; null without Makhzan, and for a client app with nothing to open it. */
  officeRequests: OfficeRequestsReader | null;
  on: {
    conversations: boolean;
    conversationKinds: readonly ConversationKind[];
    vatPeriods: boolean;
    holds: boolean;
    form101: boolean;
    /** The operator approved them to create customers. */
    customers: boolean;
  };
}
type Ctx = DeskWaitingContext;

const hasClients = (ctx: Ctx) => ctx.clients.length > 0;
const businessIds = (ctx: Ctx) => ctx.clients.filter((c) => c.business).map((c) => c.profileId);
const payrollIds = (ctx: Ctx) => businessIds(ctx).filter((id) => ctx.payrollClients.includes(id));
const clientOf = (ctx: Ctx, profileId: string) => {
  const client = ctx.clients.find((c) => c.profileId === profileId);
  return client ? { profileId, name: client.name } : null;
};

const conversations: WaitingSource<Ctx> = {
  id: 'conversation',
  filter: 'MESSAGES',
  open: (ctx) => ctx.on.conversations && ctx.conversationBooks.length > 0,
  async find(ctx) {
    // Unread first: the page holds every unread one until a read one follows
    const rows = await ctx.store.support.listForAccountant({ accountantUserId: ctx.userId, organizationIds: ctx.conversationBooks, kinds: ctx.on.conversationKinds, limit: WAITING_READ, after: null });
    return found(
      rows
        .filter((r) => r.unread)
        .map((r) => item({ id: `conversation:${r.thread.id}`, action: 'ANSWER', opens: { kind: 'THREAD', id: r.thread.id, params: { thread: r.thread.kind } }, at: r.thread.lastMessageAt.toISOString(), client: { profileId: r.thread.organizationId, name: r.profileName } })),
    );
  },
};

interface ClientPeriod {
  profileId: string;
  record: VatPeriodRecord;
  view: VatClientView;
}
const latestIn = async (ctx: Ctx, wanted: (p: ClientPeriod) => boolean): Promise<ClientPeriod[]> => {
  const views = await ctx.vatViews();
  return ctx.clients.flatMap((c) => {
    const view = views.get(c.profileId);
    const latest = view?.latest ? { profileId: c.profileId, record: view.latest, view } : null;
    return latest && wanted(latest) ? [latest] : [];
  });
};
const periodOf = ({ record, view }: ClientPeriod) => vatPackFor(view.country).vat.periods.fromKey(record.periodKey);
const dueOf = (p: ClientPeriod) => {
  const period = periodOf(p);
  return period ? vatPackFor(p.view.country).vat.periods.dueDate(period) : null;
};

function periodItem(ctx: Ctx, source: 'vat_ready' | 'vat_missing', p: ClientPeriod, count: number | null): WaitingItem {
  const period = periodOf(p);
  return item({
    id: `${source}:${p.profileId}:${p.record.periodKey}`,
    action: source === 'vat_ready' ? 'OPEN' : 'ASK',
    opens: { kind: 'VAT_PERIOD', id: p.record.periodKey },
    dueOn: dueOf(p),
    at: (p.record.doneAt ?? p.record.announcedAt).toISOString(),
    count,
    period: period ? { key: period.key, kind: period.kind, year: period.year, firstMonth: period.firstMonth, lastMonth: period.lastMonth } : null,
    client: clientOf(ctx, p.profileId),
  });
}

/** The client says everything is in: the accountant's to look at. MUT-2527: every period handed over, an old month sent late too; the first sent first. */
const vatReady: WaitingSource<Ctx> = {
  id: 'vat_ready',
  filter: 'VAT',
  open: (ctx) => ctx.on.vatPeriods && hasClients(ctx),
  async find(ctx) {
    const [views, handedOver] = await Promise.all([ctx.vatViews(), ctx.store.vatPeriods.handedOverOf(ctx.clients.map((c) => c.profileId))]);
    const sent = [...handedOver].flatMap(([profileId, records]) => {
      const view = views.get(profileId);
      return view ? records.map((record) => ({ profileId, record, view })) : [];
    });
    sent.sort((a, b) => (a.record.doneAt?.getTime() ?? 0) - (b.record.doneAt?.getTime() ?? 0) || a.record.periodKey.localeCompare(b.record.periodKey));
    return found(sent.map((p) => periodItem(ctx, 'vat_ready', p, null)));
  },
};

/** Not sent, and its filing day is within a week or past: ask the client. One already asked waits on the client. */
const vatMissing: WaitingSource<Ctx> = {
  id: 'vat_missing',
  filter: 'VAT',
  open: (ctx) => ctx.on.vatPeriods && hasClients(ctx),
  async find(ctx) {
    const zones = new Map(ctx.clients.map((c) => [c.profileId, c.timezone]));
    const late = await latestIn(ctx, (p) => {
      const due = dueOf(p);
      return p.record.state === 'OPEN' && due !== null && due <= addDays(todayIn(zones.get(p.profileId)!, ctx.now), DUE_SOON_DAYS);
    });
    late.sort((a, b) => (dueOf(a) ?? '').localeCompare(dueOf(b) ?? ''));
    // How many receipts are missing is read only for the rows shown
    const items = await Promise.all(
      late.slice(0, WAITING_ITEMS).map(async (p) => {
        const period = periodOf(p);
        const [counts] = period ? await ctx.store.reminders.periodCounts(p.profileId, [period]) : [];
        return periodItem(ctx, 'vat_missing', p, counts ? missingReceiptsOf(counts) : null);
      }),
    );
    return { count: late.length, items };
  },
};

const holds: WaitingSource<Ctx> = {
  id: 'allocation_hold',
  filter: 'DOCUMENTS',
  open: (ctx) => ctx.on.holds && businessIds(ctx).length > 0,
  async find(ctx) {
    // One the accountant approved waits for the owner to send it again
    const waiting = OPEN_ALLOCATION_HOLD_STATUSES.filter((s) => s !== 'CONTINUE_APPROVED');
    const rows = await ctx.store.issuing.allocationHoldsAcross(businessIds(ctx), waiting, WAITING_READ);
    return found(rows.map((h) => item({ id: `allocation_hold:${h.id}`, action: 'DECIDE', opens: { kind: 'ALLOCATION_HOLD', id: h.requestKey, params: { docType: h.docType } }, party: h.customerName, amountMinor: h.grossMinor.toString(), currency: h.currency, at: h.createdAt.toISOString(), client: clientOf(ctx, h.organizationId) })));
  },
};

const form101: WaitingSource<Ctx> = {
  id: 'form_101',
  filter: 'CHECK',
  open: (ctx) => ctx.on.form101 && ACCOUNTANT_REVIEWS_FORM_101 && payrollIds(ctx).length > 0,
  async find(ctx) {
    return found(await form101Items(ctx.store, await ctx.store.form101.listQueueAcross(payrollIds(ctx), WAITING_READ), new Map(ctx.clients.map((c) => [c.profileId, c.name]))));
  },
};

/** A customer this accountant created who never signed in and whose link no longer works (the desk's Resend link and New code). */
const clientInvite: WaitingSource<Ctx> = {
  id: 'client_invite',
  filter: 'CLIENTS',
  open: (ctx) => ctx.on.customers,
  async find(ctx) {
    const rows = await ctx.store.provision.customersOf(ctx.userId, { limit: WAITING_READ });
    const stuck = rows.filter((r) => ['link_expired', 'code_locked'].includes(customerView(r, ctx.now, false).state));
    return found(stuck.map((r) => item({ id: `client_invite:${r.userId}`, action: 'RESEND', opens: { kind: 'CUSTOMER', id: r.userId }, party: r.profile?.name ?? r.displayName, at: r.provisionedAt.toISOString() })));
  },
};

/** A month of hours an HR app filed, until every employee in it has a payslip newer than their hours. Employees are counted, never named. */
const payrollHours: WaitingSource<Ctx> = {
  id: 'payroll_hours',
  filter: 'DOCUMENTS',
  open: (ctx) => ctx.hoursDesk !== null && businessIds(ctx).length > 0,
  async find(ctx) {
    const months = await ctx.hoursDesk!.waiting(ctx.userId, businessIds(ctx));
    return found(months.map((m) => item({ id: `payroll_hours:${m.profileId}:${m.month}`, action: 'OPEN', opens: { kind: 'PAYROLL_MONTH', id: m.month }, at: m.since.toISOString(), count: m.employees, client: clientOf(ctx, m.profileId) })));
  },
};

/** MUT-2694: a request that needs the office: documents to review, declined, or its email did not arrive. Never a document's name or the client's reason. */
const documentRequests: WaitingSource<Ctx> = {
  id: 'document_request',
  filter: 'DOCUMENTS',
  open: (ctx) => ctx.officeRequests !== null && hasClients(ctx),
  async find(ctx) {
    const rows = await ctx.officeRequests!(ctx.userId, ctx.clients.map((c) => c.profileId), WAITING_READ);
    return found(
      rows.map((row) => {
        const { id, organizationId, snapshot, createdAt, readAt } = row.request;
        const reason = officeReasonOf(row);
        const since = { DECLINED: readAt, TO_REVIEW: row.toReviewSince, NOT_DELIVERED: null }[reason];
        return item({
          id: `document_request:${id}`,
          action: reason === 'TO_REVIEW' ? 'CHECK' : 'OPEN',
          opens: { kind: 'DOCUMENT_REQUEST', id, params: { reason } },
          at: since?.toISOString() ?? snapshot.remindedAt ?? snapshot.sentAt ?? createdAt.toISOString(),
          count: row.toReview || null,
          client: clientOf(ctx, organizationId),
        });
      }),
    );
  },
};

export const DESK_WAITING_SOURCES: readonly WaitingSource<Ctx>[] = [form101, documentRequests, holds, payrollHours, conversations, vatReady, vatMissing, clientInvite];
