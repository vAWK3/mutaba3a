import { STUDIO } from './clientBooksApi';

/**
 * MUT-1288: an in-memory general ledger for a client's book (`/v1/clients/{STUDIO}/ledger/…`), mounted through
 * ClientBooksApi's `extend` with `features: ['general_ledger']`. A posted entry changes the figures, as the server's would;
 * the server's own rules (who may read, balance, idempotency) are server tests.
 */
const BASE = `/v1/clients/${STUDIO}/ledger`;
const uuid = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Type = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
interface Account { id: string; code: string; en: string; ar: string; he: string; type: Type; allowManual: boolean }
const account = (n: number, code: string, en: string, ar: string, he: string, type: Type, allowManual = true): Account => ({ id: uuid(n), code, en, ar, he, type, allowManual });
export const ACCOUNTS = {
  bank: account(1, '1100', 'Bank', 'البنك', 'בנק', 'ASSET'),
  customers: account(2, '1200', 'Customers', 'الزبائن', 'לקוחות', 'ASSET', false),
  equity: account(3, '3100', 'Retained earnings', 'الأرباح المحتجزة', 'עודפים', 'EQUITY'),
  income: account(4, '4000', 'Services', 'خدمات', 'שירותים', 'INCOME'),
  rent: account(5, '5100', 'Rent', 'إيجار', 'שכירות', 'EXPENSE'),
  tips: account(6, '2300', 'Tips payable', 'بقشيش للدفع', 'טיפים לתשלום', 'LIABILITY'),
};
const CHART = Object.values(ACCOUNTS);
export const EXPENSE_CATEGORY = '99999999-0000-4000-8000-000000000001';

interface Entry { id: string; number: number; date: string; kind: string; memo: string | null; source: { type: string; id: string } | null; reversalOf: string | null; reversedBy: string | null; lines: Array<{ accountId: string; minor: number }> }
const money = (minor: number) => (minor / 100).toFixed(2);
const day = (offset: number) => new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);

export interface LedgerOptions {
  books?: 'none' | 'active';
  held?: boolean;
  /** Every month up to and including this one is closed. */
  closedThrough?: string;
}

export class LedgerApi {
  entries: Entry[] = [];
  mappings: Array<{ kind: string; key: string; accountId: string; version: number }> = [];
  opened: boolean;
  held: boolean;
  private polls = 0;
  years: Array<{ year: number; closedAt: string; closingEntryId: null }> = [];
  readonly year = new Date().getUTCFullYear() - 1;

  constructor(private readonly options: LedgerOptions = {}) {
    this.opened = options.books !== 'none';
    this.held = options.held ?? false;
    this.add('SOURCE', 'Website, October', [[ACCOUNTS.customers.id, 1_180_00], [ACCOUNTS.income.id, -1_180_00]], { type: 'receivable', id: uuid(101) });
    this.add('SOURCE', 'Bank transfer', [[ACCOUNTS.bank.id, 1_180_00], [ACCOUNTS.customers.id, -1_180_00]], { type: 'payment', id: uuid(102) });
    this.add('SOURCE', 'Office rent', [[ACCOUNTS.rent.id, 350_00], [ACCOUNTS.bank.id, -350_00]], { type: 'expense', id: uuid(103) });
  }

  add(kind: string, memo: string | null, lines: Array<[string, number]>, source: Entry['source'] = null, date = day(0), reversalOf: string | null = null): Entry {
    const number = this.entries.length + 1;
    const entry: Entry = { id: uuid(500 + number), number, date, kind, memo, source, reversalOf, reversedBy: null, lines: lines.map(([accountId, minor]) => ({ accountId, minor })) };
    this.entries.push(entry);
    return entry;
  }

  private readonly names = (a: Account) => ({ ar: a.ar, en: a.en, he: a.he });
  private sumOf = (id: string, side: 1 | -1 | 0) => this.entries.flatMap((e) => e.lines).filter((l) => l.accountId === id && (side === 0 || l.minor * side > 0)).reduce((s, l) => s + l.minor, 0);
  private summary = (e: Entry) => ({ id: e.id, fiscalYear: Number(e.date.slice(0, 4)), number: e.number, entryDate: e.date, kind: e.kind, source: e.source, documentId: null, reversalOfId: e.reversalOf, reversedById: e.reversedBy, memo: e.memo, total: money(e.lines.filter((l) => l.minor > 0).reduce((s, l) => s + l.minor, 0)), homeCurrency: 'ILS', actorType: 'SYSTEM', postedAt: `${e.date}T09:00:00.000Z` });
  private detail = (e: Entry) => ({
    ...this.summary(e),
    attachmentIds: [],
    lines: e.lines.map((l, i) => ({ lineNo: i + 1, accountId: l.accountId, debit: l.minor > 0 ? money(l.minor) : null, credit: l.minor < 0 ? money(-l.minor) : null, originalAmount: money(Math.abs(l.minor)), originalCurrency: 'ILS', rate: '1.0000000000', rateSource: null, rateDate: null, customerId: null, vendorId: null, projectId: null, employeeId: null, paymentAccountId: null, memo: null })),
  });
  private amounts = (type: Type, sign: 1 | -1) => CHART.filter((a) => a.type === type && this.sumOf(a.id, 0) !== 0).map((a) => ({ accountId: a.id, code: a.code, names: this.names(a), type: a.type, amount: money(sign * this.sumOf(a.id, 0)) }));
  private total = (type: Type, sign: 1 | -1) => sign * CHART.filter((a) => a.type === type).reduce((s, a) => s + this.sumOf(a.id, 0), 0);

  answer = (method: string, path: string, url: URL, body: Record<string, unknown> | null) => {
    if (path === '/v1/expense-categories') return json({ items: [{ id: EXPENSE_CATEGORY, name: 'Software', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] });
    if (!path.startsWith(BASE)) return null;
    const at = path.slice(BASE.length);
    const q = url.searchParams;
    const head = { basis: q.get('basis') ?? 'accrual', from: q.get('from'), to: q.get('to'), homeCurrency: 'ILS' };
    if (at === '/books' && method === 'POST') return ((this.opened = true), (this.polls = 0), json(this.books('REPLAYING')));
    if (at === '/books') {
      if (!this.opened) return json({ books: null, canOpen: true, replay: null });
      const replaying = this.options.books === 'none' && (this.polls += 1) <= 2;
      return json({ books: this.books(replaying ? 'REPLAYING' : 'ACTIVE'), canOpen: true, replay: replaying ? { status: 'RUNNING', done: 1, total: 3, withoutRate: 0, refused: 0 } : null });
    }
    if (at === '/books/preview') return json({ records: 3, since: day(40), openingDate: `${day(0).slice(0, 4)}-01-01` });
    if (at === '/accounts') return json({ items: CHART.map((a) => ({ id: a.id, code: a.code, nameAr: a.ar, nameEn: a.en, nameHe: a.he, type: a.type, parentId: null, form6111Code: null, systemRole: null, allowManual: a.allowManual, archivedAt: null, version: 1 })) });
    if (at === '/mappings') return json({ items: this.mappings });
    const mapping = /^\/mappings\/([A-Z_]+)\/(.+)$/.exec(at);
    if (mapping) {
      const [kind, key] = [mapping[1]!, decodeURIComponent(mapping[2]!)];
      const before = this.mappings.find((m) => m.kind === kind && m.key === key);
      this.mappings = this.mappings.filter((m) => m !== before);
      const accountId = body?.accountId as string | null;
      if (!accountId) return json({ kind, key, accountId: null, version: 0 });
      const saved = { kind, key, accountId, version: (before?.version ?? 0) + 1 };
      this.mappings.push(saved);
      if (kind === 'PARTNER_EVENT') {
        this.held = false;
        this.add('PARTNER', 'Daily close', [[ACCOUNTS.bank.id, 40_00], [accountId, -40_00]]);
      }
      return json(saved);
    }
    if (at === '/held-events') return json({ items: this.held ? [{ id: uuid(900), provider: 'SONDOK', type: 'pos.daily_close', occurredOn: day(1), reference: { externalId: 'z-1', label: 'Z 114' }, roles: ['SONDOK:pos.daily_close:tips'], receivedAt: `${day(1)}T21:00:00Z` }] : [] });
    if (at === '/entries' && method === 'POST') {
      const given = body as { entryDate: string; memo?: string; lines: Array<{ accountId: string; debit?: string; credit?: string }> };
      if (this.options.closedThrough && given.entryDate.slice(0, 7) <= this.options.closedThrough) return refuse(409, 'PERIOD_CLOSED', { month: given.entryDate.slice(0, 7) });
      return json(this.detail(this.add('MANUAL', given.memo ?? null, given.lines.map((l) => [l.accountId, Math.round(Number(l.debit ?? 0) * 100) - Math.round(Number(l.credit ?? 0) * 100)]), null, given.entryDate)), 201);
    }
    if (at === '/entries') return json({ items: [...this.entries].reverse().map(this.summary), nextCursor: null });
    const one = /^\/entries\/([^/]+)(\/reversal)?$/.exec(at);
    if (one) {
      const entry = this.entries.find((e) => e.id === one[1]);
      if (!entry) return refuse(404, 'NOT_FOUND');
      if (!one[2]) return json(this.detail(entry));
      const made = this.add('REVERSAL', entry.memo, entry.lines.map((l) => [l.accountId, -l.minor]), null, day(0), entry.id);
      entry.reversedBy = made.id;
      return json(this.detail(made), 201);
    }
    if (at === '/reports/trial-balance') {
      const rows = CHART.filter((a) => this.entries.some((e) => e.lines.some((l) => l.accountId === a.id))).map((a) => ({ accountId: a.id, code: a.code, names: this.names(a), type: a.type, opening: '0.00', debit: money(this.sumOf(a.id, 1)), credit: money(-this.sumOf(a.id, -1)), closing: money(this.sumOf(a.id, 0)) }));
      const turnover = money(CHART.reduce((s, a) => s + this.sumOf(a.id, 1), 0));
      return json({ ...head, rows, totals: { opening: '0.00', debit: turnover, credit: turnover, closing: '0.00' } });
    }
    if (at === '/reports/account-card') {
      const a = CHART.find((x) => x.id === q.get('accountId'))!;
      let balance = 0;
      const items = this.entries.flatMap((e) => e.lines.filter((l) => l.accountId === a.id).map((l) => ({ entryId: e.id, number: e.number, date: e.date, memo: e.memo, source: e.source, debit: money(Math.max(0, l.minor)), credit: money(Math.max(0, -l.minor)), balance: money((balance += l.minor)) })));
      return json({ ...head, account: { accountId: a.id, code: a.code, names: this.names(a), type: a.type }, opening: '0.00', closing: money(balance), items, nextCursor: null });
    }
    if (at === '/reports/profit-and-loss') return json({ ...head, income: this.amounts('INCOME', -1), expenses: this.amounts('EXPENSE', 1), totalIncome: money(this.total('INCOME', -1)), totalExpenses: money(this.total('EXPENSE', 1)), net: money(this.total('INCOME', -1) - this.total('EXPENSE', 1)) });
    if (at === '/reports/balance-sheet') {
      const earnings = this.total('INCOME', -1) - this.total('EXPENSE', 1);
      return json({ ...head, assets: this.amounts('ASSET', 1), liabilities: this.amounts('LIABILITY', -1), equity: this.amounts('EQUITY', -1), earnings: money(earnings), totalAssets: money(this.total('ASSET', 1)), totalLiabilities: money(this.total('LIABILITY', -1)), totalEquity: money(this.total('EQUITY', -1) + earnings) });
    }
    if (at === '/years') return json(this.yearsBody());
    if (at === `/years/${this.year}/close`) return (this.years.push({ year: this.year, closedAt: new Date().toISOString(), closingEntryId: null }), json(this.yearsBody()));
    if (at === `/years/${this.year}/reopen`) return ((this.years = []), json(this.yearsBody()));
    return refuse(404, 'NOT_FOUND');
  };

  private books = (status: string) => ({ status, homeCurrency: 'ILS', template: 'LICENSED', activatedAt: day(0), openingDate: `${this.year}-01-01` });
  private yearsBody = () => ({ items: this.years, next: this.years.length > 0 ? this.year + 1 : this.year, closedThrough: this.options.closedThrough ?? null });
}

const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const refuse = (status: number, code: string, details: unknown = null) => json({ error: { code, message: code, details, requestId: 'qa' } }, status);
