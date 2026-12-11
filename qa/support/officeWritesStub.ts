import { RENT, STUDIO } from './clientBooksApi';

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

export class OfficeWritesStub {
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

  readonly extend = (method: string, path: string, _url: URL, body: Record<string, unknown> | null) => {
    if (method === 'GET' && path === '/v1/profile-entries') {
      const items = this.rows.map((row) => ({ kind: 'expense', profileId: STUDIO, createdAt: new Date().toISOString(), createdByUserId: row.office ? 'staff-1' : null, ...(row.office ? { createdBy: OFFICE } : {}), expense: { ...this.detail(row), receipts: undefined } }));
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
