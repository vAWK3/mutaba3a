import { RENT, STUDIO } from './clientBooksApi';
import { QA_USER_ID } from './portal';

/**
 * MUT-1728: the routes an office uses to record and amend in a client's book, mounted on ClientBooksApi through its
 * `extend` option (the base stub stays as MUT-1730 and the desk specs know it). One client book (Studio): the rent
 * expense it already has, the expenses the office records here, a closed month that refuses writes until reopened.
 */

const CATEGORY = 'c0000001-0000-4000-8000-000000000000';
const OFFICE = { kind: 'office', name: 'Dar Accounting' } as const;
const reply = (status: number, body: unknown) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const refusal = (status: number, code: string, details: unknown) => reply(status, { error: { code, message: code, details, requestId: 'qa' } });
const month = () => new Date().toISOString().slice(0, 7);
const day = (n: number) => `${month()}-${String(n).padStart(2, '0')}`;

interface Row {
  id: string;
  title: string;
  amount: string;
  occurredOn: string;
  office: boolean;
  version: number;
}

interface Received {
  id: string;
  title: string;
  amount: string;
  receivedOn: string;
  office: boolean;
  version: number;
}

interface CustomerRow {
  id: string;
  name: string;
  version: number;
  office: boolean;
}

export class OfficeWritesStub {
  /** MUT-1777: the income the office records here (received payments) and the customers it adds or edits. */
  readonly received: Received[] = [];
  readonly customers: CustomerRow[] = [{ id: 'c0000002-0000-4000-8000-000000000000', name: 'Nasser Trading', version: 1, office: false }];
  readonly incomeCreated: Array<Record<string, unknown>> = [];
  readonly paymentPatched: Array<Record<string, unknown>> = [];
  readonly customerCreated: Array<Record<string, unknown>> = [];
  readonly customerPatched: Array<Record<string, unknown>> = [];

  readonly rows: Row[] = [{ id: RENT, title: 'Office rent', amount: '350.00', occurredOn: day(3), office: false, version: 1 }];
  /** The month the client's books are closed through; null = open. */
  closed: string | null = null;
  readonly reopened: Array<{ month: string; reason: string }> = [];
  readonly created: Array<Record<string, unknown>> = [];
  readonly patched: Array<Record<string, unknown>> = [];

  private detail(row: Row) {
    return {
      id: row.id, occurredOn: row.occurredOn, amount: row.amount, currency: 'ILS', title: row.title, vendor: null, vendorId: null, categoryId: CATEGORY, customerId: null, projectId: null, notes: null,
      createdByUserId: row.office ? 'staff-1' : null, ...(row.office ? { createdBy: OFFICE } : {}), captureSource: null, vat: null, version: row.version, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), receipts: [], receiptCount: 0,
    };
  }

  private payment(row: Received) {
    const now = new Date().toISOString();
    return {
      id: row.id, number: 'PAY-0001', customerId: null, currency: 'ILS', amount: row.amount, allocated: '0.00', unallocated: row.amount, receivedOn: row.receivedOn, method: 'BANK', reference: null, receiptNumber: null, notes: null,
      status: 'POSTED', reversedAt: null, reversalReason: null, reversalReasonCode: null, replacesPaymentId: null, replacedByPaymentId: null, allocations: [], origin: 'capture', projectId: null,
      capturedBy: { userId: QA_USER_ID, displayName: 'Nour Haddad' }, captureSource: null, madeIn: null, notForInvoice: false, version: row.version, createdAt: now, updatedAt: now, ...(row.office ? { createdBy: OFFICE } : {}),
    };
  }

  private customer(row: CustomerRow) {
    const now = new Date().toISOString();
    return { id: row.id, name: row.name, email: null, phone: null, notes: null, vatTreatment: 'STANDARD_RATED', status: 'ACTIVE', archivedAt: null, externalReference: null, kind: 'PERSON', version: row.version, createdAt: now, updatedAt: now, ...(row.office ? { createdBy: OFFICE } : {}) };
  }

  readonly extend = (method: string, path: string, _url: URL, body: Record<string, unknown> | null) => {
    if (method === 'GET' && path === '/v1/customers') return reply(200, { items: this.customers.map((c) => this.customer(c)), nextCursor: null });
    if (method === 'POST' && path === '/v1/customers') {
      this.customerCreated.push(body ?? {});
      const row: CustomerRow = { id: `c0000003-0000-4000-8000-00000000000${this.customers.length}`, name: String(body?.name ?? ''), version: 1, office: true };
      this.customers.push(row);
      return reply(201, this.customer(row));
    }
    const oneCustomer = /^\/v1\/customers\/([0-9a-f-]{36})$/.exec(path);
    const customerRow = oneCustomer ? this.customers.find((c) => c.id === oneCustomer[1]) : undefined;
    if (customerRow && method === 'GET') return reply(200, this.customer(customerRow));
    if (customerRow && method === 'PATCH') {
      this.customerPatched.push(body ?? {});
      customerRow.name = String(body?.name ?? customerRow.name);
      customerRow.office = true;
      customerRow.version += 1;
      return reply(200, this.customer(customerRow));
    }
    if (method === 'POST' && path === '/v1/income') {
      this.incomeCreated.push(body ?? {});
      const row: Received = { id: `d0000000-0000-4000-8000-00000000000${this.received.length}`, title: String(body?.title ?? 'Income'), amount: String(body?.amount ?? '0'), receivedOn: String(body?.occurredOn ?? day(5)), office: true, version: 1 };
      this.received.unshift(row);
      return reply(201, { id: row.id, kind: 'received', customerId: null, projectId: null, amount: row.amount, currency: 'ILS', occurredOn: row.receivedOn, title: row.title, version: 1 });
    }
    const onePayment = /^\/v1\/payments\/([0-9a-f-]{36})$/.exec(path);
    const paymentRow = onePayment ? this.received.find((r) => r.id === onePayment[1]) : undefined;
    if (paymentRow && method === 'GET') return reply(200, this.payment(paymentRow));
    if (paymentRow && method === 'PATCH') {
      this.paymentPatched.push(body ?? {});
      paymentRow.receivedOn = String(body?.receivedOn ?? paymentRow.receivedOn);
      paymentRow.version += 1;
      return reply(200, this.payment(paymentRow));
    }
    if (method === 'GET' && path === '/v1/profile-entries') {
      const receivedItems = this.received.map((row) => ({ kind: 'received', profileId: STUDIO, createdAt: new Date().toISOString(), createdByUserId: 'staff-1', createdBy: OFFICE, origin: 'capture', settlesOwedId: null, settlesOwedIds: [], replacesPaymentId: null, income: { id: row.id, occurredOn: row.receivedOn, amount: row.amount, currency: 'ILS', title: row.title, customerId: null } }));
      const items = [...receivedItems, ...this.rows.map((row) => ({ kind: 'expense', profileId: STUDIO, createdAt: new Date().toISOString(), createdByUserId: row.office ? 'staff-1' : null, ...(row.office ? { createdBy: OFFICE } : {}), expense: { ...this.detail(row), receipts: undefined } }))];
      return reply(200, { items, nextCursor: null });
    }
    if (method === 'GET' && path === '/v1/vendors') return reply(200, { items: [] });
    if (method === 'POST' && path === '/v1/expenses') {
      this.created.push(body ?? {});
      const date = String(body?.occurredOn ?? day(5));
      if (this.closed && date.slice(0, 7) <= this.closed) return refusal(409, 'PERIOD_CLOSED', { month: date.slice(0, 7), closedThrough: this.closed });
      const row: Row = { id: `e0000000-0000-4000-8000-00000000000${this.rows.length}`, title: String(body?.title ?? 'Untitled'), amount: String(body?.amount ?? '0'), occurredOn: date, office: true, version: 1 };
      this.rows.unshift(row);
      return reply(201, this.detail(row));
    }
    const one = /^\/v1\/expenses\/([0-9a-f-]{36})$/.exec(path);
    const row = one ? this.rows.find((r) => r.id === one[1]) : undefined;
    if (row && method === 'GET') return reply(200, this.detail(row));
    if (row && method === 'PATCH') {
      this.patched.push(body ?? {});
      if (this.closed && row.occurredOn.slice(0, 7) <= this.closed) return refusal(409, 'PERIOD_CLOSED', { month: row.occurredOn.slice(0, 7), closedThrough: this.closed });
      row.amount = String(body?.amount ?? row.amount);
      row.title = String(body?.title ?? row.title);
      row.office = true;
      row.version += 1;
      return reply(200, this.detail(row));
    }
    if (method === 'POST' && path === '/v1/close/reopen') {
      this.reopened.push({ month: String(body?.month), reason: String(body?.reason) });
      this.closed = null;
      return reply(200, { closedThrough: null });
    }
    return null;
  };
}
